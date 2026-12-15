import type { NarrationRequest } from '@aiview/engine';
import type { Narration, NarrationNote } from '@aiview/protocol';

/** Names of the languages an explanation can be written in, as a model reads them. */
const LANGUAGE: Record<string, string> = {
  en: 'English',
  'pt-BR': 'Brazilian Portuguese',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  'zh-CN': 'Simplified Chinese',
};

const OPENING = 'You explain to someone who cannot read code what an AI coding agent just did.';

/**
 * Whether a prompt is one of AIView's own questions. Asking an agent app to
 * explain leaves a session in that app's records; AIView must not then show
 * its own question as if the person's agent were at work.
 */
export const isOwnQuestion = (prompt: string) => prompt.trimStart().startsWith(OPENING);

/**
 * The same for every request in a language, so a provider that caches prompt
 * prefixes can reuse it. Kept short on purpose: it is paid for on every call.
 */
export function system(locale: string): string {
  return [
    OPENING,
    `Write in ${LANGUAGE[locale] ?? 'English'}. Everyday words, short sentences, no jargon.`,
    'If a technical word cannot be avoided, say what it means in a few words.',
    'Say only what the input shows. Do not praise, warn or suggest.',
    'Answer with one JSON object and nothing else.',
  ].join(' ');
}

/** How much of each thing is sent and asked back. The quick numbers are the default. */
export const LIMITS = {
  quick: { lines: 60, width: 160, cases: 12, message: 240, thought: 1200, notes: 4 },
  deep: { lines: 140, width: 200, cases: 30, message: 600, thought: 3000, notes: 8 },
} as const;

/** The most an answer may cost, in tokens. A cut-off answer is thrown away, so these leave room. */
export const ANSWER_TOKENS = {
  quick: { code: 320, tests: 380, thought: 140 },
  deep: { code: 800, tests: 900, thought: 320 },
} as const;

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * The request as the model sees it: only what it needs, in as few characters
 * as stay readable. Keys in the answer are single letters because every
 * character a model writes is paid for at the higher output price.
 */
export function user(request: NarrationRequest): string {
  const limit = LIMITS[request.depth ? 'deep' : 'quick'];
  if (request.kind === 'thought') {
    return [
      'The agent wrote this note to itself while working. Say the same thing to the person, shorter.',
      'Answer {"s": "<at most 2 sentences>"}.',
      '',
      cut(request.text.trim(), limit.thought),
    ].join('\n');
  }

  if (request.kind === 'tests') {
    // What failed matters most, so it goes first and is never the part cut off.
    const cases = [...request.cases]
      .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail'))
      .slice(0, limit.cases);
    const lines = cases.map((test, index) => {
      const said =
        test.status === 'fail' && test.message
          ? ` :: ${cut(oneLine(test.message), limit.message)}`
          : '';
      return `${index + 1} ${test.status} ${cut(test.name, 140)}${said}`;
    });
    return [
      'The agent ran these automatic checks of the software. For each numbered check say what it makes sure of, as something a user of the software would notice; for a failed one also say why it failed.',
      'Answer {"s": "<1-2 sentences on the whole run>", "n": [{"i": <number>, "t": "<what it checks>", "w": "<why it failed, only if it failed>"}]}.',
      '',
      ...lines,
    ].join('\n');
  }

  const shown = request.lines.slice(0, limit.lines);
  const lines = shown.map((line, index) => {
    const mark = line.mark === 'add' ? '+' : line.mark === 'del' ? '-' : ' ';
    return `${index + 1}${mark}${cut(line.text, limit.width)}`;
  });
  const what =
    request.action === 'changed'
      ? 'The agent changed this file (lines with + were added, with - removed). Say what is different now for someone using the software.'
      : request.action === 'read'
        ? 'The agent read this file. Say what the file does.'
        : 'The agent wrote this file. Say what it does for someone using the software.';
  return [
    `${what} Then point at up to ${limit.notes} parts worth knowing, by their line numbers.`,
    'Answer {"s": "<1-2 sentences>", "n": [{"a": <first line>, "b": <last line>, "t": "<what this part does>"}]}.',
    '',
    `File: ${request.file}`,
    ...lines,
  ].join('\n');
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The shape of an answer, for providers that can hold a model to a schema. */
export function schema(kind: NarrationRequest['kind']): Record<string, unknown> {
  const text = { type: 'string' };
  const object = (properties: Record<string, unknown>, required: string[]) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  });
  if (kind === 'thought') return object({ s: text }, ['s']);
  const note =
    kind === 'code'
      ? object({ a: { type: 'integer' }, b: { type: 'integer' }, t: text }, ['a', 'b', 't'])
      : object({ i: { type: 'integer' }, t: text, w: text }, ['i', 't']);
  return object({ s: text, n: { type: 'array', items: note } }, ['s', 'n']);
}

/**
 * Turns a model's answer into a narration. Tolerant of a model that wraps its
 * JSON in a code fence or a sentence; anything unusable is no explanation
 * rather than a wrong one.
 */
export function parse(request: NarrationRequest, answer: string): Narration | undefined {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) return undefined;
  let data: { s?: unknown; n?: unknown };
  try {
    data = JSON.parse(answer.slice(from, to + 1));
  } catch {
    return undefined;
  }
  const summary = typeof data.s === 'string' ? data.s.trim() : '';
  if (!summary) return undefined;
  const notes: NarrationNote[] = [];
  const given = Array.isArray(data.n) ? (data.n as Record<string, unknown>[]) : [];

  if (request.kind === 'code') {
    const last = request.lines.length;
    for (const note of given) {
      const a = Number(note?.a);
      const b = Number(note?.b);
      if (typeof note?.t !== 'string' || !note.t.trim()) continue;
      // A note that points outside the code would highlight nothing: drop it.
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || a > last) continue;
      notes.push({ text: note.t.trim(), lines: [a, Math.min(b, last)] });
    }
  } else if (request.kind === 'tests') {
    const limit = LIMITS[request.depth ? 'deep' : 'quick'];
    const cases = [...request.cases]
      .sort((x, y) => Number(y.status === 'fail') - Number(x.status === 'fail'))
      .slice(0, limit.cases);
    for (const note of given) {
      const test = cases[Number(note?.i) - 1];
      if (!test || typeof note?.t !== 'string' || !note.t.trim()) continue;
      const why =
        typeof note.w === 'string' && note.w.trim() && test.status === 'fail'
          ? note.w.trim()
          : undefined;
      notes.push({ text: note.t.trim(), test: test.name, ...(why ? { why } : {}) });
    }
  }
  return { summary, notes };
}
