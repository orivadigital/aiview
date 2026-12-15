import type { AgentEventInput, Source, StopReason, ToolKind } from '@aiview/protocol';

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

/** The protocol's tool kinds, in AIView's vocabulary. */
const KINDS: Record<string, ToolKind> = {
  read: 'read',
  edit: 'edit',
  delete: 'delete',
  move: 'edit',
  search: 'search',
  execute: 'execute',
  fetch: 'web_fetch',
  think: 'other',
  switch_mode: 'other',
  other: 'other',
};

const STOPS: Record<string, StopReason> = {
  end_turn: 'completed',
  max_tokens: 'budget',
  max_turn_requests: 'budget',
  refusal: 'error',
  cancelled: 'interrupted',
};

/** The words inside a content block, or a list of them. */
function words(content: unknown): string {
  if (Array.isArray(content)) return content.map(words).filter(Boolean).join('\n');
  if (!isRecord(content)) return '';
  if (content.type === 'text') return text(content.text) ?? '';
  if (content.type === 'content') return words(content.content);
  if (content.type === 'resource' && isRecord(content.resource))
    return text(content.resource.text) ?? '';
  if (content.type === 'resource_link') return text(content.uri) ?? '';
  return '';
}

interface Call {
  started: boolean;
  finished: boolean;
  kind: ToolKind;
  input: Json;
  /** What has already been reported of the output, to send only what is new. */
  said: string;
}

/**
 * Reads one Agent Client Protocol session into AIView events.
 *
 * ACP sends text in small pieces. A person reads whole thoughts, so pieces are
 * gathered until something else happens, then handed over in one go.
 */
export class AcpSession {
  private started = false;
  private ts = 0;
  private speaking: 'user' | 'agent' | 'thought' | undefined;
  private gathered = '';
  private readonly calls = new Map<string, Call>();
  private plans = 0;
  private inTurn = false;

  constructor(
    private readonly sessionId: string,
    private readonly source: Source,
    private readonly options: { cwd?: string; fresh?: boolean } = {},
  ) {}

  /** One `session/update` notification's `update`. */
  update(update: unknown, ts?: number): AgentEventInput[] {
    if (!isRecord(update)) return [];
    if (ts !== undefined && !Number.isNaN(ts)) this.ts = ts;
    const out: Emit[] = [];
    this.open(out);
    const kind = text(update.sessionUpdate) ?? text(update.type);

    switch (kind) {
      case 'user_message_chunk':
        this.say('user', words(update.content), out);
        break;
      case 'agent_message_chunk':
        this.say('agent', words(update.content), out);
        break;
      case 'agent_thought_chunk':
        this.say('thought', words(update.content), out);
        break;
      case 'tool_call':
      case 'tool_call_update':
        this.flush(out);
        this.tool(update, out);
        break;
      case 'plan': {
        this.flush(out);
        const entries = Array.isArray(update.entries) ? (update.entries as Json[]) : [];
        if (entries.length === 0) break;
        const callId = `plan-${++this.plans}`;
        out.push({
          type: 'tool.started',
          callId,
          name: 'plan',
          kind: 'plan',
          input: {
            todos: entries.map((entry) => ({
              content: text(entry.content) ?? '',
              status: entry.status,
            })),
          },
        });
        out.push({ type: 'tool.finished', callId, ok: true });
        break;
      }
      // Not part of ACP itself: agents that keep a log add a line when a turn ends.
      case 'turn_completed':
      case 'turn_complete':
      case 'turn_end': {
        const usage = isRecord(update.usage) ? update.usage : undefined;
        this.flush(out);
        if (usage) this.usage(usage, out);
        this.end(text(update.stopReason) ?? text(update.stop_reason), out);
        break;
      }
      default:
        break;
    }
    return this.stamp(out);
  }

  /** The answer to `session/prompt`: the turn is over. */
  stopped(stopReason?: string, ts?: number): AgentEventInput[] {
    if (ts !== undefined && !Number.isNaN(ts)) this.ts = ts;
    const out: Emit[] = [];
    this.end(stopReason, out);
    return this.stamp(out);
  }

  /** A `session/prompt` request, for logs that hold requests rather than echo them as updates. */
  prompted(prompt: unknown, ts?: number): AgentEventInput[] {
    if (ts !== undefined && !Number.isNaN(ts)) this.ts = ts;
    const out: Emit[] = [];
    this.open(out);
    this.flush(out);
    const asked = words(prompt).trim();
    if (asked) {
      this.inTurn = true;
      out.push({ type: 'turn.started', prompt: asked });
    }
    return this.stamp(out);
  }

  /** The agent asks whether it may do something (`session/request_permission`). */
  asks(approvalId: string, toolCall: unknown, ts?: number): AgentEventInput[] {
    if (ts !== undefined && !Number.isNaN(ts)) this.ts = ts;
    const out: Emit[] = [];
    this.open(out);
    this.flush(out);
    const call = isRecord(toolCall) ? toolCall : {};
    const callId = text(call.toolCallId);
    const known = callId ? this.calls.get(callId) : undefined;
    const kind = known?.kind ?? KINDS[text(call.kind) ?? 'other'] ?? 'other';
    out.push({
      type: 'approval.requested',
      approvalId,
      callId,
      name: text(call.title) ?? kind,
      kind,
      input: known?.input ?? this.input(call, kind),
    });
    return this.stamp(out);
  }

  /** What was answered. */
  answered(approvalId: string, outcome: unknown, options: unknown, ts?: number): AgentEventInput[] {
    if (ts !== undefined && !Number.isNaN(ts)) this.ts = ts;
    const result = isRecord(outcome) ? outcome : {};
    let decision: 'approved' | 'denied' = 'denied';
    if (result.outcome === 'selected') {
      const picked = Array.isArray(options)
        ? (options as Json[]).find((option) => option.optionId === result.optionId)
        : undefined;
      const sense = text(picked?.kind) ?? text(result.optionId) ?? '';
      decision = /allow|approve|yes/i.test(sense) ? 'approved' : 'denied';
    }
    return this.stamp([{ type: 'approval.resolved', approvalId, decision, by: 'host' }]);
  }

  private open(out: Emit[]): void {
    if (this.started) return;
    this.started = true;
    out.push({
      type: 'session.started',
      source: this.source,
      cwd: this.options.cwd,
      ...(this.options.fresh ? { fresh: true } : {}),
    });
  }

  private say(who: 'user' | 'agent' | 'thought', piece: string, out: Emit[]): void {
    if (this.speaking !== who) this.flush(out);
    this.speaking = who;
    this.gathered += piece;
  }

  private flush(out: Emit[]): void {
    const said = this.gathered;
    const who = this.speaking;
    this.gathered = '';
    this.speaking = undefined;
    if (!who || !said.trim()) return;
    if (who === 'user') {
      this.inTurn = true;
      out.push({ type: 'turn.started', prompt: said.trim() });
    } else if (who === 'agent') out.push({ type: 'message', text: said });
    else out.push({ type: 'reasoning', text: said });
  }

  private end(stopReason: string | undefined, out: Emit[]): void {
    this.flush(out);
    if (!this.inTurn && out.length === 0) return;
    this.inTurn = false;
    out.push({ type: 'turn.ended', stop: STOPS[stopReason ?? 'end_turn'] ?? 'completed' });
  }

  private usage(usage: Json, out: Emit[]): void {
    const pick = (...keys: string[]) => {
      for (const key of keys) if (typeof usage[key] === 'number') return usage[key] as number;
      return 0;
    };
    const cached = pick(
      'cachedReadTokens',
      'cached_read_tokens',
      'cachedTokens',
      'cached_input_tokens',
    );
    out.push({
      type: 'usage',
      inputTokens: pick('inputTokens', 'input_tokens', 'promptTokens'),
      outputTokens: pick('outputTokens', 'output_tokens', 'completionTokens'),
      cachedTokens: cached,
    });
  }

  /** What the engine needs to draw the step: file, command, change, address. */
  private input(update: Json, kind: ToolKind): Json {
    const raw = isRecord(update.rawInput) ? update.rawInput : {};
    const input: Json = { ...raw };
    const location = Array.isArray(update.locations) ? (update.locations as Json[])[0] : undefined;
    const content = Array.isArray(update.content) ? (update.content as Json[]) : [];
    const diff = content.find((item) => item.type === 'diff');
    const path =
      text(diff?.path) ??
      text(location?.path) ??
      text(raw.path) ??
      text(raw.file_path) ??
      text(raw.abs_path);
    if (path && !input.file_path) input.file_path = path;
    if (diff) {
      if (typeof diff.oldText === 'string' && diff.oldText !== '') {
        input.old_string = diff.oldText;
        input.new_string = text(diff.newText) ?? '';
      } else input.content = text(diff.newText) ?? '';
    }
    if (kind === 'execute' && !input.command) {
      const title = text(update.title);
      if (title) input.command = title.replace(/^`|`$/g, '');
    }
    if (kind === 'web_fetch' && !input.url) {
      const address = /https?:\/\/\S+/.exec(text(update.title) ?? '')?.[0];
      if (address) input.url = address;
    }
    return input;
  }

  private tool(update: Json, out: Emit[]): void {
    const callId = text(update.toolCallId);
    if (!callId) return;
    let call = this.calls.get(callId);
    if (!call) {
      call = { started: false, finished: false, kind: 'other', input: {}, said: '' };
      this.calls.set(callId, call);
    }
    if (call.finished) return;
    const status = text(update.status);

    if (!call.started) {
      let kind = KINDS[text(update.kind) ?? 'other'] ?? 'other';
      const input = this.input(update, kind);
      // ACP calls both changing and creating a file an edit.
      if (kind === 'edit' && typeof input.content === 'string' && input.old_string === undefined)
        kind = 'write';
      if (
        kind === 'search' &&
        /^(web|search the web|searching the web)/i.test(text(update.title) ?? '')
      )
        kind = 'web_search';
      const title = text(update.title);
      // Agents often announce a call before they know its details. Wait for them.
      const bare = Object.keys(input).length === 0 && (!status || status === 'pending');
      if (bare && update.sessionUpdate === 'tool_call' && !title) return;
      call.started = true;
      call.kind = kind;
      call.input = input;
      out.push({ type: 'tool.started', callId, name: title ?? kind, kind, input });
    }

    const shown = Array.isArray(update.content)
      ? words((update.content as Json[]).filter((item) => item.type !== 'diff'))
      : (text(update.rawOutput) ?? '');
    if (status === 'completed' || status === 'failed') {
      call.finished = true;
      const output = shown || call.said;
      out.push({
        type: 'tool.finished',
        callId,
        ok: status === 'completed',
        output: output ? clip(output) : undefined,
      });
      this.calls.delete(callId);
    } else if (shown && shown !== call.said) {
      const fresh = shown.startsWith(call.said) ? shown.slice(call.said.length) : shown;
      call.said = shown;
      if (fresh) out.push({ type: 'tool.progress', callId, output: clip(fresh) });
    }
  }

  private stamp(out: Emit[]): AgentEventInput[] {
    return out.map(
      (event) => ({ ...event, sessionId: this.sessionId, ts: this.ts }) as AgentEventInput,
    );
  }
}
