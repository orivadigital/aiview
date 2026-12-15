import {
  CONTROL,
  type Connector,
  type ConnectorContext,
  type ControlOptions,
  type HookCall,
  HookControl,
  type HookDialect,
  type HookFeed,
} from '@aiview/engine';
import {
  type AgentEventInput,
  NO_CAPABILITIES,
  type StopReason,
  type ToolKind,
} from '@aiview/protocol';

const MAX_OUTPUT = 16_000;
const clip = (text: string) => (text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}…` : text);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** What Antigravity calls its tools, in AIView's vocabulary. */
export function toolKind(name: string): ToolKind {
  switch (name) {
    case 'run_command':
      return 'execute';
    case 'read_file':
    case 'view_file':
    case 'read_resource':
    case 'list_resources':
      return 'read';
    case 'write_file':
    case 'write_to_file':
      return 'write';
    case 'edit_file':
    case 'replace_file_content':
      return 'edit';
    case 'search_web':
      return 'web_search';
    case 'read_url_content':
      return 'web_fetch';
    case 'call_mcp_tool':
      return 'mcp';
    case 'invoke_subagent':
    case 'define_subagent':
    case 'manage_subagents':
      return 'delegate';
    case 'ask_question':
      return 'ask';
    case 'manage_task':
      return 'plan';
    default:
      if (name.startsWith('browser_')) return 'web_fetch';
      if (/grep|search|find/.test(name)) return 'search';
      return 'other';
  }
}

/** Antigravity writes `CommandLine`, `Path`, `Target`; the stage reads `command`, `file_path`, `old_string`. */
export function toolInput(name: string, args: Record<string, unknown>): Record<string, unknown> {
  const kind = toolKind(name);
  const file = text(args.Path) ?? text(args.TargetFile) ?? text(args.AbsolutePath);
  if (kind === 'execute' && text(args.CommandLine))
    return { ...args, command: args.CommandLine as string };
  if (kind === 'write' && file)
    return { file_path: file, content: text(args.Content) ?? text(args.CodeContent) ?? '' };
  if (kind === 'edit' && file)
    return {
      file_path: file,
      old_string: text(args.Target) ?? text(args.TargetContent) ?? '',
      new_string: text(args.Replacement) ?? text(args.ReplacementContent) ?? '',
    };
  if (kind === 'read' && file) return { ...args, file_path: file };
  return args;
}

/** What every Antigravity hook says, whatever the moment. */
interface HookInput {
  hookEventName?: string;
  conversationId?: string;
  rootConversationId?: string;
  cwd?: string;
  modelName?: string;
  lastUserInput?: string;
  toolCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  stepIdx?: number;
  result?: unknown;
  error?: unknown;
  terminationReason?: string;
}

const callIdOf = (input: HookInput) =>
  input.toolCall?.id ?? (input.stepIdx !== undefined ? `step-${input.stepIdx}` : undefined);

/**
 * Antigravity's `PreToolUse` hook, answered with a `decision`. `allow` is
 * Antigravity's own word for "carry on as you would have": its own permission
 * rules still apply afterwards, so saying yes in AIView never loosens them.
 */
export const antigravityDialect: HookDialect = {
  read(body) {
    const input = (body ?? {}) as HookInput;
    const name = input.toolCall?.name;
    if (input.hookEventName !== 'PreToolUse' || !input.conversationId || !name) return undefined;
    return {
      sessionId: input.conversationId,
      name,
      kind: toolKind(name),
      input: toolInput(name, input.toolCall?.args ?? {}),
      callId: callIdOf(input),
      cwd: input.cwd,
      moment: 'before',
    };
  },
  allow: () => ({ decision: 'allow' }),
  deny: (_ask, why) => ({ decision: 'deny', reason: why }),
};

function said(value: unknown): string | undefined {
  if (typeof value === 'string') return value ? clip(value) : undefined;
  if (value === undefined || value === null) return undefined;
  try {
    return clip(JSON.stringify(value, null, 2));
  } catch {
    return undefined;
  }
}

function stopOf(input: HookInput): StopReason {
  if (input.error) return 'error';
  const reason = (input.terminationReason ?? '').toLowerCase();
  if (/cancel|abort|interrupt|user/.test(reason)) return 'interrupted';
  if (/error|fail/.test(reason)) return 'error';
  if (/limit|budget|max/.test(reason)) return 'budget';
  return 'completed';
}

interface Seen {
  prompt?: string;
  /** Tools that were announced and have not reported back. */
  open: Set<string>;
}

/**
 * Shows Google Antigravity through its hooks, and controls it through the
 * same hooks. There is nothing to see until the person has let AIView add
 * itself to Antigravity's hooks: Antigravity keeps no record AIView can read.
 */
export function antigravity(hooks: HookFeed, options?: ControlOptions): Connector {
  const sessions = new Map<string, Seen>();
  let unhook: (() => void | Promise<void>) | undefined;
  let control: HookControl | undefined;
  const now = options?.now ?? Date.now;

  function handle(context: ConnectorContext, call: HookCall): void {
    const input = (isRecord(call.body) ? call.body : {}) as HookInput;
    const sessionId = input.conversationId;
    if (!sessionId || !input.hookEventName) {
      call.reply();
      return;
    }
    const emit = (event: Record<string, unknown>) =>
      context.emit({ ...event, sessionId, ts: now() } as AgentEventInput);

    let seen = sessions.get(sessionId);
    if (!seen) {
      seen = { open: new Set() };
      sessions.set(sessionId, seen);
      emit({
        type: 'session.started',
        source: { connector: 'antigravity', agent: 'Antigravity' },
        cwd: input.cwd,
        model: input.modelName,
      });
    }
    const prompt = input.lastUserInput?.trim();
    if (prompt && prompt !== seen.prompt) {
      seen.prompt = prompt;
      emit({ type: 'turn.started', prompt });
    }

    const name = input.toolCall?.name;
    const callId = callIdOf(input);
    switch (input.hookEventName) {
      case 'PreToolUse': {
        if (!name || !callId) break;
        const open = seen.open;
        open.add(callId);
        emit({
          type: 'tool.started',
          callId,
          name,
          kind: toolKind(name),
          input: toolInput(name, input.toolCall?.args ?? {}),
        });
        control!.handle({
          body: call.body,
          reply(output) {
            // A tool that was refused never reports back. Close it here.
            if (output?.decision === 'deny' && open.delete(callId))
              emit({ type: 'tool.finished', callId, ok: false, output: text(output.reason) });
            if (output) call.reply(output);
            else call.reply();
          },
        });
        return;
      }
      case 'PostToolUse': {
        if (!callId) break;
        if (!seen.open.delete(callId) && name)
          // AIView was opened in the middle of this tool.
          emit({
            type: 'tool.started',
            callId,
            name,
            kind: toolKind(name),
            input: toolInput(name, input.toolCall?.args ?? {}),
          });
        emit({
          type: 'tool.finished',
          callId,
          ok: !input.error,
          output: said(input.error) ?? said(input.result),
        });
        break;
      }
      case 'Stop':
        emit({ type: 'turn.ended', stop: stopOf(input) });
        // The same words typed again are a new turn.
        seen.prompt = undefined;
        break;
    }
    call.reply();
  }

  return {
    id: 'antigravity',
    name: 'Antigravity',
    get capabilities() {
      return hooks.connected() ? CONTROL : NO_CAPABILITIES;
    },
    start(context: ConnectorContext) {
      control = new HookControl(context, antigravityDialect, options);
      unhook = hooks.subscribe((call) => handle(context, call));
    },
    async stop() {
      control?.release();
      await unhook?.();
      sessions.clear();
    },
    async command(command) {
      return control?.command(command) ?? { ok: false, error: 'unsupported' };
    },
  };
}
