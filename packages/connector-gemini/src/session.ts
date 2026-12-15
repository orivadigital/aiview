import type { AgentEventInput, ToolKind } from '@aiview/protocol';

type Emit = AgentEventInput extends infer E
  ? E extends unknown
    ? Omit<E, 'sessionId' | 'ts'>
    : never
  : never;

type Json = Record<string, unknown>;

const MAX_OUTPUT = 16_000;
const clip = (text: string) => (text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}…` : text);
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** What Gemini CLI calls its tools, in AIView's vocabulary. */
export function toolKind(name: string): ToolKind {
  if (/^(read_file|read_many_files|list_directory)$/.test(name)) return 'read';
  if (/^(glob|search_file_content|grep|grep_search)$/.test(name)) return 'search';
  if (name === 'write_file') return 'write';
  if (name === 'replace' || name === 'edit') return 'edit';
  if (name === 'run_shell_command') return 'execute';
  if (name === 'web_fetch') return 'web_fetch';
  if (name === 'google_web_search') return 'web_search';
  if (name === 'write_todos') return 'plan';
  if (name === 'ask_user') return 'ask';
  if (name.includes('__')) return 'mcp';
  return 'other';
}

/** The words of a message: Gemini writes them as a string or as a list of parts. */
function words(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content))
    return content.map((part) => (isRecord(part) ? (text(part.text) ?? '') : '')).join('');
  return '';
}

/** What a tool gave back, wherever this version of Gemini CLI put it. */
function output(call: Json): string | undefined {
  const results = Array.isArray(call.result) ? (call.result as Json[]) : [];
  for (const part of results) {
    const response = isRecord(part.functionResponse) ? part.functionResponse.response : undefined;
    if (isRecord(response)) {
      const said = text(response.output) ?? text(response.error) ?? text(response.content);
      if (said) return clip(said);
    }
  }
  const shown = text(call.resultDisplay);
  return shown ? clip(shown) : undefined;
}

function input(name: string, args: Json): Json {
  const out: Json = { ...args };
  const path = text(args.file_path) ?? text(args.absolute_path) ?? text(args.path);
  if (path && !out.file_path) out.file_path = path;
  if (name === 'web_fetch' && !out.url) {
    const address = /https?:\/\/[^\s"')]+/.exec(text(args.prompt) ?? '')?.[0];
    if (address) out.url = address;
  }
  if (name === 'write_todos' && Array.isArray(args.todos))
    out.todos = (args.todos as Json[]).map((todo) => ({
      content: text(todo.description) ?? text(todo.content) ?? '',
      status: todo.status,
    }));
  return out;
}

interface Seen {
  thoughts: number;
  said: boolean;
  counted: boolean;
  started: Set<string>;
  finished: Set<string>;
}

/**
 * Reads one Gemini CLI session into AIView events.
 *
 * Gemini CLI does not append to a log: it rewrites one JSON file with the
 * whole conversation each time something happens. So every time the file
 * changes it is read again in full, and only what was not there before is
 * reported.
 */
export class GeminiSession {
  private started = false;
  private readonly seen = new Map<string, Seen>();
  private inTurn = false;
  private lastTs = 0;

  constructor(
    readonly file: string,
    private readonly fallbackId: string,
  ) {}

  sessionId = '';

  read(raw: string): AgentEventInput[] {
    let session: unknown;
    try {
      session = JSON.parse(raw);
    } catch {
      // Caught in the middle of being written. The next change brings it whole.
      return [];
    }
    if (!isRecord(session) || !Array.isArray(session.messages)) return [];
    if (!this.sessionId) this.sessionId = text(session.sessionId) ?? this.fallbackId;

    const out: (Emit & { at: number })[] = [];
    const push = (event: Emit) => out.push({ ...event, at: this.lastTs });
    const messages = session.messages as Json[];

    if (!this.started && messages.length > 0) {
      this.started = true;
      const first = Date.parse(text(session.startTime) ?? '');
      if (!Number.isNaN(first)) this.lastTs = first;
      const model = messages.map((message) => text(message.model)).find(Boolean);
      push({
        type: 'session.started',
        source: { connector: 'gemini', agent: 'Gemini CLI' },
        model,
        fresh: true,
      });
    }

    messages.forEach((message, index) => {
      const id = text(message.id) ?? `#${index}`;
      const ts = Date.parse(text(message.timestamp) ?? '');
      if (!Number.isNaN(ts)) this.lastTs = Math.max(this.lastTs, ts);
      let seen = this.seen.get(id);
      const isNew = !seen;
      if (!seen) {
        seen = {
          thoughts: 0,
          said: false,
          counted: false,
          started: new Set(),
          finished: new Set(),
        };
        this.seen.set(id, seen);
      }

      if (message.type === 'user') {
        if (!isNew) return;
        const prompt = words(message.content).trim();
        if (!prompt) return;
        if (this.inTurn) push({ type: 'turn.ended', stop: 'completed' });
        this.inTurn = true;
        push({ type: 'turn.started', prompt });
        return;
      }
      if (message.type === 'error' || message.type === 'warning') {
        if (isNew)
          push({
            type: 'notice',
            level: message.type === 'error' ? 'error' : 'warning',
            code: 'agent',
            text: words(message.content),
          });
        return;
      }
      if (message.type !== 'gemini') return;

      const thoughts = Array.isArray(message.thoughts) ? (message.thoughts as Json[]) : [];
      for (const thought of thoughts.slice(seen.thoughts)) {
        const subject = text(thought.subject);
        const body = text(thought.description) ?? '';
        const whole = subject ? `**${subject}**\n\n${body}` : body;
        if (whole.trim()) push({ type: 'reasoning', text: whole });
      }
      seen.thoughts = thoughts.length;

      const calls = Array.isArray(message.toolCalls) ? (message.toolCalls as Json[]) : [];
      // Gemini often says a line before it acts; keep that order when there is both.
      const said = words(message.content);
      if (!seen.said && said.trim() && calls.length > 0) {
        seen.said = true;
        push({ type: 'message', text: said });
      }
      let pending = false;
      calls.forEach((call, position) => {
        const callId = text(call.id) ?? `${id}:${position}`;
        const name = text(call.name) ?? 'tool';
        if (!seen.started.has(callId)) {
          seen.started.add(callId);
          push({
            type: 'tool.started',
            callId,
            name,
            kind: toolKind(name),
            input: input(name, isRecord(call.args) ? call.args : {}),
          });
        }
        const status = text(call.status);
        const done = status === 'success' || status === 'error' || status === 'cancelled';
        if (done && !seen.finished.has(callId)) {
          seen.finished.add(callId);
          push({ type: 'tool.finished', callId, ok: status === 'success', output: output(call) });
        }
        if (!done) pending = true;
      });
      if (!seen.said && said.trim()) {
        seen.said = true;
        push({ type: 'message', text: said });
      }

      const tokens = isRecord(message.tokens) ? message.tokens : undefined;
      if (tokens && !seen.counted) {
        seen.counted = true;
        const cached = Number(tokens.cached) || 0;
        push({
          type: 'usage',
          inputTokens: Math.max(0, (Number(tokens.input) || 0) - cached),
          outputTokens: (Number(tokens.output) || 0) + (Number(tokens.thoughts) || 0),
          cachedTokens: cached,
        });
      }

      // A reply with words and nothing left to run is where Gemini hands back to the person.
      const last = index === messages.length - 1;
      if (isNew && last && this.inTurn && calls.length === 0 && said.trim() && !pending) {
        this.inTurn = false;
        push({ type: 'turn.ended', stop: 'completed' });
      }
    });

    return out.map(
      ({ at, ...event }) => ({ ...event, sessionId: this.sessionId, ts: at }) as AgentEventInput,
    );
  }
}
