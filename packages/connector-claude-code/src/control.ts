import { assessRisk, type ConnectorContext, formatRiskReason } from '@aiview/engine';
import type { AgentEventInput, Capabilities, Command, CommandResult } from '@aiview/protocol';
import { toolKind } from './tools';

/** One call from a Claude Code hook. It is answered exactly once. */
export interface HookCall {
  /** What Claude Code sent: the hook's JSON input. */
  body: unknown;
  /** The hook's JSON output. Nothing means "no opinion": Claude Code carries on as if AIView were not there. */
  reply(output?: Record<string, unknown>): void;
}

/**
 * Whatever delivers hook calls: the desktop app's local listener, or a test.
 * Hooks only arrive once the person has let AIView add itself to Claude Code's
 * settings; `connected` says whether that is so.
 */
export interface HookFeed {
  subscribe(listener: (call: HookCall) => void): () => void | Promise<void>;
  connected(): boolean;
}

export interface ControlOptions {
  /**
   * Ask the person before anything hard to undo, even when Claude Code itself
   * would not have asked (for example in an auto-accept mode).
   */
  askBeforeRisky?: boolean;
  /** How long a question waits here before it goes back to Claude Code's own prompt. */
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

interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  agent_id?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_use_id?: string;
  cwd?: string;
}

interface Pending {
  sessionId: string;
  event: 'PreToolUse' | 'PermissionRequest';
  reply: HookCall['reply'];
  timer: ReturnType<typeof setTimeout>;
}

/** Just under Claude Code's own ten-minute limit for a hook, so AIView answers before it is cut off. */
const HOLD_MS = 9 * 60_000;

const allow = (event: Pending['event']) =>
  event === 'PermissionRequest'
    ? { hookSpecificOutput: { hookEventName: event, decision: { behavior: 'allow' } } }
    : { hookSpecificOutput: { hookEventName: event, permissionDecision: 'allow' } };

const deny = (event: Pending['event'], why: string) =>
  event === 'PermissionRequest'
    ? { hookSpecificOutput: { hookEventName: event, decision: { behavior: 'deny', message: why } } }
    : {
        hookSpecificOutput: {
          hookEventName: event,
          permissionDecision: 'deny',
          permissionDecisionReason: why,
        },
      };

/**
 * Turns Claude Code's hooks into control: answering its permission questions
 * from AIView, stopping what must never happen, asking first before what is
 * hard to undo, and holding the agent still while paused.
 *
 * It never makes Claude Code less careful: the only thing it ever allows is
 * what the person just allowed by hand. With AIView closed the hooks fail to
 * connect and Claude Code behaves exactly as before.
 */
export class ClaudeCodeControl {
  private readonly pending = new Map<string, Pending>();
  private readonly paused = new Set<string>();
  /** Calls held back while their session is paused. */
  private readonly held = new Map<string, HookCall['reply'][]>();
  private count = 0;

  constructor(
    private readonly context: ConnectorContext,
    private readonly options: ControlOptions = {},
  ) {}

  handle(call: HookCall): void {
    const input = (call.body ?? {}) as HookInput;
    const sessionId = input.session_id;
    const name = input.tool_name;
    const event = input.hook_event_name;
    if (!sessionId || !name || (event !== 'PreToolUse' && event !== 'PermissionRequest')) {
      call.reply();
      return;
    }
    const toolInput = input.tool_input ?? {};
    const kind = toolKind(name);
    const risk = assessRisk(kind, name, toolInput, input.cwd);
    const base = { sessionId, agentId: input.agent_id, callId: input.tool_use_id, name, kind };

    if (event === 'PermissionRequest') {
      // Claude Code is about to ask the person. Let them answer here instead.
      this.ask(base, toolInput, event, call.reply);
      return;
    }

    if (risk.tier === 4) {
      // Shown as a question that policy answered, so the stage says "stopped before it happened".
      const approvalId = this.nextId();
      this.emit({ type: 'approval.requested', approvalId, input: toolInput, ...base });
      this.emit({
        type: 'approval.resolved',
        sessionId,
        approvalId,
        decision: 'denied',
        by: 'policy',
      });
      const why = risk.reasons.map((reason) => formatRiskReason(reason)).join('; ');
      call.reply(
        deny(
          event,
          `Stopped by AIView: ${why}. Do not try to work around this; tell the person instead.`,
        ),
      );
      return;
    }

    const proceed = () => {
      if (risk.tier === 3 && this.options.askBeforeRisky !== false)
        this.ask(base, toolInput, event, call.reply);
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
        if (!pending || pending.sessionId !== command.sessionId)
          return { ok: false, error: 'unknown_approval' };
        const approved = command.type === 'approve';
        pending.reply(
          approved
            ? allow(pending.event)
            : deny(
                pending.event,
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

  private ask(
    base: {
      sessionId: string;
      agentId?: string;
      callId?: string;
      name: string;
      kind: ReturnType<typeof toolKind>;
    },
    input: Record<string, unknown>,
    event: Pending['event'],
    reply: HookCall['reply'],
  ): void {
    const approvalId = this.nextId();
    const timer = setTimeout(() => {
      // Nobody answered here. Hand the question back to Claude Code's own prompt.
      reply();
      this.settle(approvalId, 'expired');
    }, this.options.holdMs ?? HOLD_MS);
    this.pending.set(approvalId, { sessionId: base.sessionId, event, reply, timer });
    this.emit({ type: 'approval.requested', approvalId, input, ...base });
  }

  private settle(approvalId: string, decision: 'approved' | 'denied' | 'expired'): void {
    const pending = this.pending.get(approvalId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(approvalId);
    this.emit({
      type: 'approval.resolved',
      sessionId: pending.sessionId,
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
