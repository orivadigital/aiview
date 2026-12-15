import type {
  AgentEventInput,
  Capabilities,
  Command,
  CommandResult,
  ToolKind,
} from '@aiview/protocol';
import type { ConnectorContext } from './connector';
import { formatRiskReason } from './phrases';
import { assessRisk } from './risk';

/** One call from an agent's hook. It is answered exactly once. */
export interface HookCall {
  /** What the agent sent: the hook's JSON input. */
  body: unknown;
  /** The hook's JSON output. Nothing means "no opinion": the agent carries on as if AIView were not there. */
  reply(output?: Record<string, unknown>): void;
}

/**
 * Whatever delivers hook calls: the desktop app's local listener, or a test.
 * Hooks only arrive once the person has let AIView add itself to the agent's
 * settings; `connected` says whether that is so.
 */
export interface HookFeed {
  subscribe(listener: (call: HookCall) => void): () => void | Promise<void>;
  connected(): boolean;
}

export interface ControlOptions {
  /**
   * Ask the person before anything hard to undo, even when the agent itself
   * would not have asked (for example in an auto-accept mode).
   */
  askBeforeRisky?: boolean;
  /** How long a question waits here before it goes back to the agent's own prompt. */
  holdMs?: number;
  now?: () => number;
}

export const CONTROL: Capabilities = {
  pause: true,
  approve: true,
  editInput: false,
  steer: false,
  rewind: false,
};

/** An event before it is given its time. */
type Timeless = AgentEventInput extends infer E
  ? E extends unknown
    ? Omit<E, 'ts'>
    : never
  : never;

/** One thing an agent is about to do, as its hook told it. */
export interface HookAsk {
  sessionId: string;
  /** The tool, in the agent's own name for it. */
  name: string;
  kind: ToolKind;
  input: Record<string, unknown>;
  callId?: string;
  agentId?: string;
  cwd?: string;
  /**
   * `permission`: the agent was about to ask the person anyway. `before`: it
   * was not going to ask, and AIView may still stop it or ask first.
   */
  moment: 'before' | 'permission';
}

/**
 * How one agent's hooks speak: what a call looks like and how to answer it.
 * Every agent that offers a hook before its tools run fits this shape; they
 * differ only in the names of the fields.
 */
export interface HookDialect {
  /** A call this dialect does not understand is answered with no opinion. */
  read(body: unknown): HookAsk | undefined;
  allow(ask: HookAsk): Record<string, unknown>;
  deny(ask: HookAsk, why: string): Record<string, unknown>;
}

interface Pending {
  ask: HookAsk;
  reply: HookCall['reply'];
  timer: ReturnType<typeof setTimeout>;
}

/** Just under the ten minutes agents give a hook, so AIView answers before it is cut off. */
const HOLD_MS = 9 * 60_000;

/**
 * Turns an agent's hooks into control: answering its permission questions
 * from AIView, stopping what must never happen, asking first before what is
 * hard to undo, and holding the agent still while paused.
 *
 * It never makes an agent less careful: the only thing it ever allows is what
 * the person just allowed by hand. With AIView closed the hooks fail to
 * connect and the agent behaves exactly as before.
 */
export class HookControl {
  private readonly pending = new Map<string, Pending>();
  private readonly paused = new Set<string>();
  /** Calls held back while their session is paused. */
  private readonly held = new Map<string, HookCall['reply'][]>();
  private count = 0;

  constructor(
    private readonly context: ConnectorContext,
    private readonly dialect: HookDialect,
    private readonly options: ControlOptions = {},
  ) {}

  handle(call: HookCall): void {
    const ask = this.dialect.read(call.body);
    if (!ask) {
      call.reply();
      return;
    }
    const { sessionId } = ask;
    const risk = assessRisk(ask.kind, ask.name, ask.input, ask.cwd);

    if (ask.moment === 'permission') {
      // The agent is about to ask the person. Let them answer here instead.
      this.ask(ask, call.reply);
      return;
    }

    if (risk.tier === 4) {
      // Shown as a question that policy answered, so the stage says "stopped before it happened".
      const approvalId = this.nextId();
      this.emit({ type: 'approval.requested', approvalId, ...asked(ask) });
      this.emit({
        type: 'approval.resolved',
        sessionId,
        approvalId,
        decision: 'denied',
        by: 'policy',
      });
      const why = risk.reasons.map((reason) => formatRiskReason(reason)).join('; ');
      call.reply(
        this.dialect.deny(
          ask,
          `Stopped by AIView: ${why}. Do not try to work around this; tell the person instead.`,
        ),
      );
      return;
    }

    const proceed = () => {
      if (risk.tier === 3 && this.options.askBeforeRisky !== false) this.ask(ask, call.reply);
      else call.reply();
    };
    if (this.paused.has(sessionId)) {
      const held = this.held.get(sessionId) ?? [];
      held.push(proceed);
      this.held.set(sessionId, held);
    } else {
      proceed();
    }
  }

  command(command: Command): CommandResult {
    switch (command.type) {
      case 'pause':
        if (!this.paused.has(command.sessionId)) {
          this.paused.add(command.sessionId);
          this.emit({ type: 'session.paused', sessionId: command.sessionId, paused: true });
        }
        return { ok: true };
      case 'resume':
        this.resume(command.sessionId);
        return { ok: true };
      case 'approve':
      case 'deny': {
        const pending = this.pending.get(command.approvalId);
        if (!pending || pending.ask.sessionId !== command.sessionId)
          return { ok: false, error: 'unknown_approval' };
        const approved = command.type === 'approve';
        pending.reply(
          approved
            ? this.dialect.allow(pending.ask)
            : this.dialect.deny(
                pending.ask,
                command.reason ??
                  'The person said no to this in AIView. Do not retry it; ask them what to do instead.',
              ),
        );
        this.settle(command.approvalId, approved ? 'approved' : 'denied');
        return { ok: true };
      }
      default:
        return { ok: false, error: 'unsupported' };
    }
  }

  /** Lets everything go, as when AIView closes: no call is left hanging. */
  release(): void {
    for (const id of [...this.pending.keys()]) {
      this.pending.get(id)!.reply();
      this.settle(id, 'expired');
    }
    for (const sessionId of [...this.paused]) this.resume(sessionId);
  }

  private resume(sessionId: string): void {
    if (!this.paused.delete(sessionId)) return;
    this.emit({ type: 'session.paused', sessionId, paused: false });
    for (const proceed of this.held.get(sessionId) ?? []) proceed();
    this.held.delete(sessionId);
  }

  private ask(ask: HookAsk, reply: HookCall['reply']): void {
    const approvalId = this.nextId();
    const timer = setTimeout(() => {
      // Nobody answered here. Hand the question back to the agent's own prompt.
      reply();
      this.settle(approvalId, 'expired');
    }, this.options.holdMs ?? HOLD_MS);
    this.pending.set(approvalId, { ask, reply, timer });
    this.emit({ type: 'approval.requested', approvalId, ...asked(ask) });
  }

  private settle(approvalId: string, decision: 'approved' | 'denied' | 'expired'): void {
    const pending = this.pending.get(approvalId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(approvalId);
    this.emit({
      type: 'approval.resolved',
      sessionId: pending.ask.sessionId,
      approvalId,
      decision,
      by: decision === 'expired' ? 'host' : 'user',
    });
  }

  private emit(event: Timeless): void {
    this.context.emit({ ...event, ts: (this.options.now ?? Date.now)() } as AgentEventInput);
  }

  private nextId(): string {
    return `hook-${++this.count}`;
  }
}

/** The part of a question that goes on the approval event. */
const asked = (ask: HookAsk) => ({
  sessionId: ask.sessionId,
  agentId: ask.agentId,
  callId: ask.callId,
  name: ask.name,
  kind: ask.kind,
  input: ask.input,
});

interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  agent_id?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_use_id?: string;
  cwd?: string;
}

const eventOf = (ask: HookAsk) =>
  ask.moment === 'permission' ? 'PermissionRequest' : 'PreToolUse';

/**
 * The hook format Claude Code defined, which Codex took over field for field:
 * `PreToolUse` before every tool and `PermissionRequest` when the agent would
 * ask the person. `kindOf` is the only thing that differs: each agent has its
 * own names for its tools. `sessionOf` is for an agent whose records name a
 * session differently from its hooks.
 */
export function preToolUseDialect(
  kindOf: (name: string) => ToolKind,
  sessionOf: (input: Record<string, unknown>) => string | undefined = () => undefined,
): HookDialect {
  return {
    read(body) {
      const input = (body ?? {}) as HookInput;
      const sessionId = sessionOf(input as Record<string, unknown>) ?? input.session_id;
      const name = input.tool_name;
      const event = input.hook_event_name;
      if (!sessionId || !name || (event !== 'PreToolUse' && event !== 'PermissionRequest'))
        return undefined;
      return {
        sessionId,
        name,
        kind: kindOf(name),
        input: input.tool_input ?? {},
        callId: input.tool_use_id,
        agentId: input.agent_id,
        cwd: input.cwd,
        moment: event === 'PermissionRequest' ? 'permission' : 'before',
      };
    },
    allow: (ask) =>
      ask.moment === 'permission'
        ? { hookSpecificOutput: { hookEventName: eventOf(ask), decision: { behavior: 'allow' } } }
        : { hookSpecificOutput: { hookEventName: eventOf(ask), permissionDecision: 'allow' } },
    deny: (ask, why) =>
      ask.moment === 'permission'
        ? {
            hookSpecificOutput: {
              hookEventName: eventOf(ask),
              decision: { behavior: 'deny', message: why },
            },
          }
        : {
            hookSpecificOutput: {
              hookEventName: eventOf(ask),
              permissionDecision: 'deny',
              permissionDecisionReason: why,
            },
          },
  };
}
