import type { AgentEventInput, ToolKind } from '@aiview/protocol';

type Emit = AgentEventInput extends infer E
  ? E extends unknown
    ? Omit<E, 'sessionId' | 'ts'>
    : never
  : never;

const MAX_OUTPUT = 16_000;
const clip = (text: string) => (text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}…` : text);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** What Pi calls its tools, in AIView's vocabulary. Extensions add tools of their own. */
export function toolKind(name: string): ToolKind {
  switch (name) {
    case 'bash':
      return 'execute';
    case 'read':
    case 'ls':
      return 'read';
    case 'write':
      return 'write';
    case 'edit':
      return 'edit';
    case 'grep':
    case 'find':
      return 'search';
    default:
      if (/web_?search/i.test(name)) return 'web_search';
      if (/fetch|browse/i.test(name)) return 'web_fetch';
      if (/todo|plan/i.test(name)) return 'plan';
      return 'other';
  }
}

/** The words in a message: Pi writes either plain text or a list of blocks. */
function words(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (isRecord(block) && block.type === 'text' ? (text(block.text) ?? '') : ''))
    .filter(Boolean)
    .join('\n');
}

/**
 * One tool call as the steps AIView shows. Pi names a file `path` and can make
 * several replacements in one `edit`; each replacement is its own step.
 */
export function steps(
  name: string,
  input: Record<string, unknown>,
): { kind: ToolKind; input: Record<string, unknown> }[] {
  const kind = toolKind(name);
  const file = text(input.path) ?? text(input.file_path);
  if (kind === 'write' && file)
    return [{ kind, input: { file_path: file, content: text(input.content) ?? '' } }];
  if (kind === 'edit' && file) {
    const edits = Array.isArray(input.edits) ? input.edits.filter(isRecord) : [input];
    const made = edits.map((edit) => ({
      kind,
      input: {
        file_path: file,
        old_string: text(edit.oldText) ?? '',
        new_string: text(edit.newText) ?? '',
      },
    }));
    if (made.length > 0) return made;
  }
  if (kind === 'read' && file) return [{ kind, input: { ...input, file_path: file } }];
  return [{ kind, input }];
}

const STOPS: Record<string, 'completed' | 'interrupted' | 'error' | 'budget'> = {
  stop: 'completed',
  aborted: 'interrupted',
  error: 'error',
  length: 'budget',
};

/**
 * Reads one Pi session file into AIView events.
 *
 * The file is a tree: going back and trying again adds a branch instead of
 * rewriting anything. AIView shows it in the order it was written, which is
 * the order things happened in.
 */
export class PiSession {
  private started = false;
  private lastTs = 0;
  private cwd: string | undefined;
  private title: string | undefined;
  /** Calls that became more than one step (an edit with several replacements). */
  private readonly parts = new Map<string, string[]>();

  constructor(
    private readonly sessionId: string,
    private readonly fresh = false,
  ) {}

  feed(raw: string): AgentEventInput[] {
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!isRecord(entry)) return [];
    const ts = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : Number.NaN;
    if (!Number.isNaN(ts)) this.lastTs = ts;

    const out: Emit[] = [];
    if (entry.type === 'session') this.cwd = text(entry.cwd) ?? this.cwd;
    else if (entry.type === 'session_info') this.title = text(entry.name) ?? this.title;
    else if (entry.type === 'compaction')
      this.open(out, undefined).push({ type: 'notice', level: 'info', code: 'compacted' });
    else if (entry.type === 'message' && isRecord(entry.message)) this.message(entry.message, out);

    return out.map(
      (event) => ({ ...event, sessionId: this.sessionId, ts: this.lastTs }) as AgentEventInput,
    );
  }

  private open(out: Emit[], model: string | undefined): Emit[] {
    if (!this.started) {
      this.started = true;
      out.push({
        type: 'session.started',
        source: { connector: 'pi', agent: 'Pi' },
        cwd: this.cwd,
        model,
        title: this.title,
        ...(this.fresh ? { fresh: true } : {}),
      });
    }
    return out;
  }

  private message(message: Record<string, unknown>, out: Emit[]): void {
    if (message.role === 'user') {
      const prompt = words(message.content).trim();
      if (prompt) this.open(out, undefined).push({ type: 'turn.started', prompt });
      return;
    }
    if (message.role === 'toolResult') {
      const callId = text(message.toolCallId);
      if (!callId) return;
      const output = words(message.content);
      const ids = this.parts.get(callId) ?? [callId];
      this.parts.delete(callId);
      // The result belongs to the call as a whole; it is shown on its last step.
      ids.forEach((id, index) => {
        this.open(out, undefined).push({
          type: 'tool.finished',
          callId: id,
          ok: message.isError !== true,
          output: index === ids.length - 1 && output ? clip(output) : undefined,
        });
      });
      return;
    }
    if (message.role !== 'assistant') return;

    this.open(out, text(message.model));
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (!isRecord(block)) continue;
      if (block.type === 'text') {
        const said = text(block.text);
        if (said?.trim()) out.push({ type: 'message', text: said });
      } else if (block.type === 'thinking') {
        const thought = text(block.thinking);
        if (thought?.trim()) out.push({ type: 'reasoning', text: thought });
      } else if (block.type === 'toolCall') {
        const callId = text(block.id);
        const name = text(block.name);
        if (!callId || !name) continue;
        const made = steps(name, isRecord(block.arguments) ? block.arguments : {});
        const ids = made.map((_, index) => (index === 0 ? callId : `${callId}#${index + 1}`));
        if (ids.length > 1) this.parts.set(callId, ids);
        made.forEach((step, index) => {
          out.push({ type: 'tool.started', callId: ids[index]!, name, ...step });
        });
      }
    }

    const usage = isRecord(message.usage) ? message.usage : undefined;
    if (usage) {
      const cost = isRecord(usage.cost) ? Number(usage.cost.total) : Number(usage.cost);
      out.push({
        type: 'usage',
        inputTokens: Number(usage.input) || 0,
        outputTokens: Number(usage.output) || 0,
        cachedTokens: Number(usage.cacheRead) || 0,
        ...(Number.isFinite(cost) && cost > 0 ? { costUsd: cost } : {}),
      });
    }
    const stop = STOPS[text(message.stopReason) ?? ''];
    if (stop) {
      if (stop === 'error' && text(message.errorMessage))
        out.push({
          type: 'notice',
          level: 'error',
          code: 'error',
          text: text(message.errorMessage),
        });
      out.push({ type: 'turn.ended', stop });
    }
  }
}
