import type { AgentEventInput, ToolKind } from '@aiview/protocol';

type Emit = AgentEventInput extends infer E
  ? E extends unknown
    ? Omit<E, 'sessionId' | 'ts'>
    : never
  : never;

interface Line {
  timestamp?: string;
  type?: string;
  payload?: Record<string, unknown>;
}

const MAX_OUTPUT = 16_000;
const clip = (text: string) => (text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}…` : text);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** What Codex calls its tools, in AIView's vocabulary. */
export function toolKind(name: string): ToolKind {
  if (/^(shell|shell_command|exec_command|local_shell|container\.exec|write_stdin)$/.test(name))
    return 'execute';
  if (name === 'apply_patch') return 'edit';
  if (name === 'update_plan') return 'plan';
  if (name === 'web_search' || name === 'web_search_call') return 'web_search';
  if (/^(read_file|view_image|list_dir)$/.test(name)) return 'read';
  if (name === 'grep_files') return 'search';
  if (name.startsWith('mcp__') || name.includes('__')) return 'mcp';
  return 'other';
}

/**
 * Codex wraps commands the way a shell is started: `["bash", "-lc", "npm test"]`.
 * A person wants to see `npm test`.
 */
function command(input: Record<string, unknown>): string | undefined {
  const raw = input.command ?? input.cmd;
  if (typeof raw === 'string') return raw;
  if (!Array.isArray(raw)) return undefined;
  const parts = raw.map(String);
  if (parts.length === 3 && /^(-lc|-c)$/.test(parts[1]!) && /(ba|z|)sh$/.test(parts[0]!))
    return parts[2];
  return parts.join(' ');
}

/**
 * One file change out of a patch in Codex's own format:
 *
 *     *** Begin Patch
 *     *** Update File: src/a.ts
 *     @@
 *     -old
 *     +new
 *     *** End Patch
 */
export interface PatchedFile {
  action: 'add' | 'update' | 'delete';
  path: string;
  /** For an added file: its content. */
  content?: string;
  /** For an updated file: the lines taken out and put in. */
  removed?: string;
  added?: string;
}

export function readPatch(patch: string): PatchedFile[] {
  const files: PatchedFile[] = [];
  let current: PatchedFile | undefined;
  const removed: string[] = [];
  const added: string[] = [];
  const close = () => {
    if (!current) return;
    if (current.action === 'add') current.content = added.join('\n');
    else if (current.action === 'update') {
      current.removed = removed.join('\n');
      current.added = added.join('\n');
    }
    files.push(current);
    removed.length = 0;
    added.length = 0;
  };
  for (const line of patch.split('\n')) {
    const header = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    if (header) {
      close();
      current = {
        action: header[1]!.toLowerCase() as PatchedFile['action'],
        path: header[2]!.trim(),
      };
    } else if (!current || line.startsWith('***') || line.startsWith('@@')) {
      // Patch markers and hunk headers carry no content.
    } else if (line.startsWith('+')) added.push(line.slice(1));
    else if (line.startsWith('-')) removed.push(line.slice(1));
  }
  close();
  return files;
}

/** What a tool wrote back. Codex wraps it in JSON with the exit code beside it. */
function result(output: unknown): { ok: boolean; output?: string } {
  let body: unknown = output;
  if (typeof output === 'string') {
    try {
      body = JSON.parse(output);
    } catch {
      return { ok: true, output: clip(output) };
    }
  }
  if (!isRecord(body))
    return { ok: true, output: typeof output === 'string' ? clip(output) : undefined };
  const said = text(body.output) ?? text(body.content) ?? text(body.stdout);
  const meta = isRecord(body.metadata) ? body.metadata : body;
  const code = typeof meta.exit_code === 'number' ? meta.exit_code : undefined;
  return {
    ok: body.success !== false && (code === undefined || code === 0),
    output: said ? clip(said) : undefined,
  };
}

/**
 * Reads one Codex rollout file into AIView events.
 *
 * A rollout says most things twice: once as what was sent to the model
 * (`response_item`) and once as what was shown to the person (`event_msg`).
 * Prompts, replies and thoughts are taken from what was shown, because that
 * leaves out the instructions Codex adds on its own. Tool calls are taken
 * from what was sent, because only that side has them.
 */
export class CodexRollout {
  private started = false;
  private lastTs = 0;
  private cwd: string | undefined;
  private model: string | undefined;
  private lastUsage = '';
  /** Calls that became more than one step (a patch touching several files). */
  private readonly parts = new Map<string, string[]>();

  constructor(
    private readonly sessionId: string,
    private readonly fresh = false,
  ) {}

  feed(raw: string): AgentEventInput[] {
    let line: Line;
    try {
      line = JSON.parse(raw) as Line;
    } catch {
      return [];
    }
    const payload = line.payload;
    if (!isRecord(payload)) return [];
    const ts = line.timestamp ? Date.parse(line.timestamp) : Number.NaN;
    if (!Number.isNaN(ts)) this.lastTs = ts;

    const out: Emit[] = [];
    if (line.type === 'session_meta') this.cwd = text(payload.cwd) ?? this.cwd;
    else if (line.type === 'turn_context') {
      this.cwd = text(payload.cwd) ?? this.cwd;
      this.model = text(payload.model) ?? this.model;
    }
    if (!this.started && (line.type === 'event_msg' || line.type === 'response_item')) {
      this.started = true;
      out.push({
        type: 'session.started',
        source: { connector: 'codex', agent: 'Codex' },
        cwd: this.cwd,
        model: this.model,
        ...(this.fresh ? { fresh: true } : {}),
      });
    }

    if (line.type === 'event_msg') this.shown(payload, out);
    else if (line.type === 'response_item') this.sent(payload, out);
    else if (line.type === 'compacted')
      out.push({ type: 'notice', level: 'info', code: 'compacted' });

    return out.map(
      (event) => ({ ...event, sessionId: this.sessionId, ts: this.lastTs }) as AgentEventInput,
    );
  }

  private shown(payload: Record<string, unknown>, out: Emit[]): void {
    switch (payload.type) {
      case 'user_message': {
        const prompt = text(payload.message)?.trim();
        if (prompt) out.push({ type: 'turn.started', prompt });
        break;
      }
      case 'agent_message': {
        const said = text(payload.message);
        if (said?.trim()) out.push({ type: 'message', text: said });
        break;
      }
      case 'agent_reasoning': {
        const thought = text(payload.text);
        if (thought?.trim()) out.push({ type: 'reasoning', text: thought });
        break;
      }
      case 'task_complete':
        out.push({ type: 'turn.ended', stop: 'completed' });
        break;
      case 'turn_aborted':
        out.push({ type: 'turn.ended', stop: 'interrupted' });
        break;
      case 'error':
        out.push({ type: 'notice', level: 'error', code: 'error', text: text(payload.message) });
        break;
      case 'context_compacted':
        out.push({ type: 'notice', level: 'info', code: 'compacted' });
        break;
      case 'token_count': {
        const info = isRecord(payload.info) ? payload.info : undefined;
        const last = info && isRecord(info.last_token_usage) ? info.last_token_usage : undefined;
        if (!last) break;
        // Codex repeats the same count; only a new one is new spending.
        const signature = JSON.stringify(last);
        if (signature === this.lastUsage) break;
        this.lastUsage = signature;
        const cached = Number(last.cached_input_tokens) || 0;
        out.push({
          type: 'usage',
          inputTokens: Math.max(0, (Number(last.input_tokens) || 0) - cached),
          outputTokens: Number(last.output_tokens) || 0,
          cachedTokens: cached,
        });
        break;
      }
    }
  }

  private sent(payload: Record<string, unknown>, out: Emit[]): void {
    const callId = text(payload.call_id) ?? text(payload.id);
    switch (payload.type) {
      case 'function_call':
      case 'custom_tool_call':
      case 'local_shell_call': {
        if (!callId) break;
        const name = text(payload.name) ?? (payload.type === 'local_shell_call' ? 'shell' : 'tool');
        this.call(callId, name, payload, out);
        break;
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        if (!callId) break;
        const done = result(payload.output);
        const ids = this.parts.get(callId) ?? [callId];
        this.parts.delete(callId);
        // The result belongs to the call as a whole; it is shown on its last step.
        ids.forEach((id, index) => {
          out.push({
            type: 'tool.finished',
            callId: id,
            ok: done.ok,
            output: index === ids.length - 1 ? done.output : undefined,
          });
        });
        break;
      }
      case 'web_search_call': {
        const action = isRecord(payload.action) ? payload.action : {};
        const query = text(action.query);
        const id = callId ?? `search-${this.lastTs}`;
        out.push({
          type: 'tool.started',
          callId: id,
          name: 'web_search',
          kind: 'web_search',
          input: query ? { query } : {},
        });
        out.push({ type: 'tool.finished', callId: id, ok: payload.status !== 'failed' });
        break;
      }
    }
  }

  private call(callId: string, name: string, payload: Record<string, unknown>, out: Emit[]): void {
    let input: Record<string, unknown> = {};
    const raw = payload.arguments ?? payload.input ?? payload.action;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        input = isRecord(parsed) ? parsed : { input: raw };
      } catch {
        input = { input: raw };
      }
    } else if (isRecord(raw)) input = raw;

    const kind = toolKind(name);
    if (kind === 'execute') {
      const run = command(input);
      // Codex also edits files by running `apply_patch` through the shell.
      const patch = run && /\*\*\* Begin Patch/.test(run) ? run : undefined;
      if (!patch) {
        out.push({
          type: 'tool.started',
          callId,
          name,
          kind,
          input: run ? { ...input, command: run } : input,
        });
        return;
      }
      input = { input: patch };
    }
    const patch = text(input.input) ?? text(input.patch);
    if ((name === 'apply_patch' || kind === 'execute') && patch) {
      const files = readPatch(patch);
      if (files.length > 0) {
        // Each file a patch touches is its own step on the stage.
        const ids = files.map((_, index) => (index === 0 ? callId : `${callId}#${index + 1}`));
        this.parts.set(callId, ids);
        files.forEach((file, index) => {
          const base = { type: 'tool.started' as const, callId: ids[index]!, name: 'apply_patch' };
          if (file.action === 'add')
            out.push({
              ...base,
              kind: 'write',
              input: { file_path: file.path, content: file.content ?? '' },
            });
          else if (file.action === 'delete')
            out.push({ ...base, kind: 'delete', input: { file_path: file.path } });
          else
            out.push({
              ...base,
              kind: 'edit',
              input: {
                file_path: file.path,
                old_string: file.removed ?? '',
                new_string: file.added ?? '',
              },
            });
        });
        return;
      }
    }
    if (kind === 'plan' && Array.isArray(input.plan)) {
      // Codex plans in `{ step, status }`; AIView reads `{ content, status }`.
      input = {
        todos: (input.plan as Record<string, unknown>[]).map((item) => ({
          content: text(item.step) ?? '',
          status: item.status,
        })),
      };
    }
    out.push({ type: 'tool.started', callId, name, kind, input });
  }
}
