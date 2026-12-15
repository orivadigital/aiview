import type {
  BrowserScene,
  CodeLine,
  CodeScene,
  FindMatch,
  PageBlock,
  PlanStep,
  Scene,
  ToolKind,
  WebResult,
} from '@aiview/protocol';
import { clip, commandOf, displayPath, fileOf, hostOf } from './describe';
import { languageOf, outlineOf, roleOf } from './role';
import { parseTests, runnerOf, stripAnsi } from './tests-output';

type Input = Record<string, unknown>;

/** Lines of code kept on a scene. The interface shows a few and unfolds the rest. */
const MAX_CODE_LINES = 60;
const MAX_LINE = 240;
const MAX_TERMINAL_LINES = 16;
const MAX_RESULTS = 8;
const MAX_MATCHES = 8;

const text = (input: Input, ...keys: string[]): string | undefined => {
  for (const key of keys) if (typeof input[key] === 'string') return input[key] as string;
  return undefined;
};
const cut = (line: string) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line);
const split = (content: string) => content.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');

/**
 * The scene a tool call opens with, from its input alone. `updateScene` fills
 * it in as output arrives. Returns nothing when words say it all.
 */
export function startScene(
  kind: ToolKind,
  input: Input,
  cwd: string | undefined,
  phraseKey: string,
): Scene | undefined {
  switch (kind) {
    case 'write':
    case 'edit':
    case 'read':
    case 'delete': {
      const path = fileOf(input);
      return path ? codeScene(kind, displayPath(path, cwd), input) : undefined;
    }
    case 'execute': {
      const command = commandOf(input);
      if (!command) return undefined;
      if (phraseKey === 'run.tests') {
        return {
          type: 'tests',
          runner: runnerOf(command),
          state: 'running',
          passed: 0,
          failed: 0,
          skipped: 0,
          cases: [],
        };
      }
      return { type: 'terminal', command, output: [], more: 0, state: 'running' };
    }
    case 'web_search': {
      const query = text(input, 'query', 'q', 'search_query');
      return query
        ? {
            type: 'browser',
            mode: 'search',
            query,
            results: [],
            blocks: [],
            more: 0,
            state: 'loading',
          }
        : undefined;
    }
    case 'web_fetch': {
      const url = text(input, 'url', 'uri', 'href');
      return url
        ? {
            type: 'browser',
            mode: 'page',
            url,
            site: hostOf(url),
            results: [],
            blocks: [],
            more: 0,
            state: 'loading',
          }
        : undefined;
    }
    case 'plan': {
      const steps = planSteps(input);
      return steps.length > 0 ? { type: 'plan', steps } : undefined;
    }
    case 'search': {
      const query = text(input, 'pattern', 'query', 'q', 'glob', 'regex');
      return query ? { type: 'find', query, matches: [], more: 0, state: 'running' } : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The scene after more output arrived. `done` is set once the tool finished;
 * until then the output is partial and the scene stays in motion.
 */
export function updateScene(scene: Scene, output: string, done?: { ok: boolean }): Scene {
  switch (scene.type) {
    case 'tests': {
      const parsed = parseTests(output);
      const state = !done ? 'running' : parsed.failed > 0 || !done.ok ? 'failed' : 'passed';
      return { ...scene, ...parsed, state };
    }
    case 'terminal': {
      const lines = stripAnsi(output)
        .replace(/\s+$/, '')
        .split(/\r?\n/)
        .filter((line, i, all) => line !== '' || i < all.length - 1);
      const shown = output.trim() === '' ? [] : lines.slice(-MAX_TERMINAL_LINES).map(cut);
      return {
        ...scene,
        output: shown,
        more: Math.max(0, lines.length - shown.length),
        state: !done ? 'running' : done.ok ? 'ok' : 'failed',
      };
    }
    case 'browser':
      if (!done) return scene;
      if (!done.ok) return { ...scene, state: 'failed' };
      return scene.mode === 'search'
        ? { ...scene, results: webResults(output), state: 'done' }
        : { ...scene, ...pageSummary(output), state: 'done' };
    case 'find': {
      const found = findMatches(output);
      return { ...scene, ...found, state: done ? 'done' : 'running' };
    }
    case 'code': {
      if (scene.action !== 'read' || !done?.ok || output === '') return scene;
      const content = numbered(output);
      const plain = content.map((line) => line.text).join('\n');
      return {
        ...scene,
        role: roleOf(scene.file, plain),
        outline: outlineOf(plain),
        lines: content.slice(0, MAX_CODE_LINES),
        more: Math.max(0, content.length - MAX_CODE_LINES),
      };
    }
    default:
      return scene;
  }
}

/** A scene can no longer be in motion once its turn is over. */
export function settleScene(scene: Scene): Scene {
  switch (scene.type) {
    case 'tests':
      return scene.state === 'running'
        ? { ...scene, state: scene.failed > 0 ? 'failed' : 'passed' }
        : scene;
    case 'terminal':
      return scene.state === 'running' ? { ...scene, state: 'ok' } : scene;
    case 'browser':
      return scene.state === 'loading' ? { ...scene, state: 'done' } : scene;
    case 'find':
      return scene.state === 'running' ? { ...scene, state: 'done' } : scene;
    default:
      return scene;
  }
}

function codeScene(
  kind: 'write' | 'edit' | 'read' | 'delete',
  file: string,
  input: Input,
): CodeScene {
  const base = {
    type: 'code' as const,
    file,
    language: languageOf(file),
    outline: [] as string[],
    lines: [] as CodeLine[],
    more: 0,
    added: 0,
    removed: 0,
  };
  if (kind === 'read') return { ...base, action: 'read', role: roleOf(file) };
  if (kind === 'delete') return { ...base, action: 'deleted', role: roleOf(file) };

  if (kind === 'write') {
    const content = text(input, 'content', 'contents', 'file_text', 'text') ?? '';
    const all = content === '' ? [] : split(content);
    return {
      ...base,
      action: 'created',
      role: roleOf(file, content),
      outline: outlineOf(content),
      lines: all.slice(0, MAX_CODE_LINES).map((line, index) => ({ n: index + 1, text: cut(line) })),
      more: Math.max(0, all.length - MAX_CODE_LINES),
      added: all.length,
    };
  }

  const lines = changedLines(input);
  const added = lines.filter((line) => line.mark === 'add').length;
  const removed = lines.filter((line) => line.mark === 'del').length;
  const after = lines
    .filter((line) => line.mark !== 'del')
    .map((line) => line.text)
    .join('\n');
  return {
    ...base,
    action: 'changed',
    role: roleOf(file, after),
    lines: lines.slice(0, MAX_CODE_LINES),
    more: Math.max(0, lines.length - MAX_CODE_LINES),
    added,
    removed,
  };
}

/** What an edit removed and added, from whichever shape the agent used. */
function changedLines(input: Input): CodeLine[] {
  const patch = text(input, 'patch', 'diff');
  if (patch) {
    return split(patch)
      .filter((line) => !/^(\+\+\+|---|@@|\*\*\*|diff |index )/.test(line))
      .map(
        (line): CodeLine =>
          line.startsWith('+')
            ? { text: cut(line.slice(1)), mark: 'add' }
            : line.startsWith('-')
              ? { text: cut(line.slice(1)), mark: 'del' }
              : { text: cut(line.replace(/^ /, '')) },
      );
  }
  const edits = Array.isArray(input.edits) ? (input.edits as Input[]) : [input];
  const lines: CodeLine[] = [];
  for (const edit of edits) {
    const before = text(edit, 'old_string', 'old_str', 'oldText', 'old_text');
    const after = text(edit, 'new_string', 'new_str', 'newText', 'new_text');
    if (before === undefined && after === undefined) continue;
    if (lines.length > 0) lines.push({ text: '⋯' });
    lines.push(...diffLines(before ? split(before) : [], after ? split(after) : []));
  }
  return lines;
}

/** Marks what differs between two fragments, keeping a little of what did not. */
function diffLines(before: string[], after: string[]): CodeLine[] {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++;
  const context = 2;
  return [
    ...before.slice(Math.max(0, head - context), head).map((line) => ({ text: cut(line) })),
    ...before
      .slice(head, before.length - tail)
      .map((line): CodeLine => ({ text: cut(line), mark: 'del' })),
    ...after
      .slice(head, after.length - tail)
      .map((line): CodeLine => ({ text: cut(line), mark: 'add' })),
    ...after
      .slice(after.length - tail, after.length - tail + context)
      .map((line) => ({ text: cut(line) })),
  ];
}

/** File contents as agents print them: with or without a line number in front. */
function numbered(output: string): CodeLine[] {
  return split(output).map((line, index) => {
    const match = /^\s*(\d+)(?:→|\t|\s*\|\s?)(.*)$/.exec(line);
    return match
      ? { n: Number(match[1]), text: cut(match[2]!) }
      : { n: index + 1, text: cut(line) };
  });
}

function planSteps(input: Input): PlanStep[] {
  const list = [input.todos, input.plan, input.steps, input.items].find(Array.isArray) as
    | unknown[]
    | undefined;
  if (!list) return [];
  return list.flatMap((item): PlanStep[] => {
    if (typeof item === 'string') return [{ text: item, status: 'todo' }];
    if (item === null || typeof item !== 'object') return [];
    const record = item as Input;
    const label = text(record, 'content', 'text', 'step', 'title', 'description', 'task');
    if (!label) return [];
    const status = String(record.status ?? '').toLowerCase();
    return [
      {
        text: clip(label, 160),
        status: /^(completed|done|complete)$/.test(status)
          ? 'done'
          : /^(in_progress|in-progress|doing|active|started)$/.test(status)
            ? 'doing'
            : 'todo',
      },
    ];
  });
}

function webResults(output: string): WebResult[] {
  const results: WebResult[] = [];
  const add = (title: string, url: string, snippet?: string) => {
    if (results.length >= MAX_RESULTS || results.some((result) => result.url === url)) return;
    const site = hostOf(url);
    results.push({
      title: clip(title, 120) || site,
      url,
      site,
      snippet: snippet ? clip(snippet, 200) : undefined,
    });
  };
  const plain = (value: string) => value.replace(/\\(["\\/])/g, '$1');
  for (const match of output.matchAll(
    /"title"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"url"\s*:\s*"((?:[^"\\]|\\.)*)"(?:\s*,\s*"(?:snippet|description|content)"\s*:\s*"((?:[^"\\]|\\.)*)")?/g,
  ))
    add(plain(match[1]!), plain(match[2]!), match[3] ? plain(match[3]) : undefined);
  for (const match of output.matchAll(
    /"url"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"title"\s*:\s*"((?:[^"\\]|\\.)*)"/g,
  ))
    add(plain(match[2]!), plain(match[1]!));
  for (const match of output.matchAll(/\[([^\]\n]{2,160})\]\((https?:\/\/[^)\s]+)\)/g))
    add(match[1]!, match[2]!);
  if (results.length === 0) {
    for (const match of output.matchAll(/https?:\/\/[^\s"'<>)\]]+/g))
      add(hostOf(match[0]), match[0]);
  }
  return results;
}

const MAX_PAGE_CHARS = 6000;
const MAX_BLOCKS = 60;

/** Markdown and HTML marks removed, leaving what a person would read. */
function inline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/(\*\*|__|\*|`|~~)/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Turns HTML into the line-based text the block reader understands. */
function fromHtml(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-6])[^>]*>/gi, (_, level: string) => `\n\n${'#'.repeat(Number(level))} `)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<(p|div|section|article|tr|br|ul|ol|table|blockquote|\/h[1-6])[^>]*>/gi, '\n\n');
}

/** Lays a page out as headings, paragraphs, lists and tables, the way a reader view does. */
export function pageBlocks(output: string): { blocks: PageBlock[]; more: number } {
  const source = /<(html|body|div|p|h[1-6])\b/i.test(output) ? fromHtml(output) : output;
  const blocks: PageBlock[] = [];
  let used = 0;
  let paragraph: string[] = [];
  let fence: string[] | undefined;
  const full = () => used >= MAX_PAGE_CHARS || blocks.length >= MAX_BLOCKS;
  const push = (block: PageBlock, size: number) => {
    if (full()) return;
    blocks.push(block);
    used += size;
  };
  const flush = () => {
    const text = inline(paragraph.join(' '));
    paragraph = [];
    if (text) push({ type: 'text', text }, text.length);
  };

  for (const raw of source.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (fence) {
      if (/^\s*```/.test(line)) {
        const text = fence.join('\n');
        push({ type: 'code', text }, text.length);
        fence = undefined;
      } else fence.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) {
      flush();
      fence = [];
      continue;
    }
    const trimmed = line.trim();
    if (trimmed === '' || /^([-*_=])\1{2,}$/.test(trimmed)) {
      flush();
      continue;
    }
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(trimmed);
    const item = /^(?:[-*+•]|\d+[.)])\s+(.+)$/.exec(trimmed);
    const last = blocks.at(-1);
    if (heading) {
      flush();
      const text = inline(heading[1]!);
      if (text) push({ type: 'heading', text }, text.length);
    } else if (item) {
      flush();
      const text = inline(item[1]!);
      if (!text) continue;
      if (last?.type === 'list' && !full()) {
        last.items.push(text);
        used += text.length;
      } else push({ type: 'list', items: [text] }, text.length);
    } else if (/^\|.*\|$/.test(trimmed)) {
      flush();
      if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;
      const row = trimmed.slice(1, -1).split('|').map(inline);
      if (last?.type === 'table' && !full()) {
        last.rows.push(row);
        used += trimmed.length;
      } else push({ type: 'table', rows: [row] }, trimmed.length);
    } else if (trimmed.startsWith('>')) {
      flush();
      const text = inline(trimmed.replace(/^>+\s?/, ''));
      if (last?.type === 'quote' && !full()) {
        last.text += ` ${text}`;
        used += text.length;
      } else if (text) push({ type: 'quote', text }, text.length);
    } else paragraph.push(trimmed);
  }
  flush();
  const total = inline(source).length;
  return { blocks, more: full() ? Math.max(0, total - used) : 0 };
}

function pageSummary(output: string): Pick<BrowserScene, 'title' | 'excerpt' | 'blocks' | 'more'> {
  const page = pageBlocks(output);
  const named = /<title[^>]*>([^<]+)<\/title>/i.exec(output)?.[1];
  const first = page.blocks[0];
  // A page that opens with its own heading is titled by it; do not show it twice.
  const heading = first?.type === 'heading' ? first.text : undefined;
  const title = named ? inline(named) : heading;
  const blocks = heading && heading === title ? page.blocks.slice(1) : page.blocks;
  const lead = blocks.find((block) => block.type === 'text');
  return {
    title: title ? clip(title, 120) : undefined,
    excerpt: lead?.type === 'text' ? clip(lead.text, 420) : undefined,
    blocks,
    more: page.more,
  };
}

function findMatches(output: string): { matches: FindMatch[]; more: number } {
  const matches: FindMatch[] = [];
  let total = 0;
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || /^(found|no (files|matches)|\d+ (files|matches))/i.test(line)) continue;
    const hit = /^([^\s:][^:]*?\.[A-Za-z0-9]+):(\d+)(?::\d+)?:?\s?(.*)$/.exec(line);
    const path = hit ? undefined : /^[^\s:]+[/.][^\s:]*$/.exec(line)?.[0];
    if (!hit && !path) continue;
    total++;
    if (matches.length >= MAX_MATCHES) continue;
    matches.push(
      hit
        ? { file: hit[1]!, line: Number(hit[2]), text: hit[3] ? cut(hit[3].trim()) : undefined }
        : { file: path! },
    );
  }
  return { matches, more: total - matches.length };
}
