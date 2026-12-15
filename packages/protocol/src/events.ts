import { z } from 'zod';

/**
 * What kind of action a tool call is, independent of which agent made it.
 * Connectors map their agent's tool names onto this small vocabulary so the
 * rest of AIView never needs to know that "Bash", "shell" and "run_command"
 * are the same thing.
 */
export const ToolKind = z.enum([
  'read',
  'search',
  'edit',
  'write',
  'delete',
  'execute',
  'web_fetch',
  'web_search',
  'plan',
  'delegate',
  'ask',
  'mcp',
  'other',
]);
export type ToolKind = z.infer<typeof ToolKind>;

/** Where an event came from. */
export const Source = z.object({
  /** Connector id, e.g. `claude-code`. */
  connector: z.string(),
  /** Human name of the agent, e.g. `Claude Code`. */
  agent: z.string(),
  /** The harness running the agent, when known, e.g. `T3 Code`. */
  harness: z.string().optional(),
});
export type Source = z.infer<typeof Source>;

export const StopReason = z.enum(['completed', 'interrupted', 'error', 'budget', 'unknown']);
export type StopReason = z.infer<typeof StopReason>;

const base = {
  /** Session this event belongs to. Unique per connector. */
  sessionId: z.string(),
  /** Epoch milliseconds, as reported by the agent when available. */
  ts: z.number(),
  /** Set when the event was produced by a subagent rather than the main agent. */
  agentId: z.string().optional(),
};

const jsonRecord = z.record(z.string(), z.unknown());

export const SessionStarted = z.object({
  ...base,
  type: z.literal('session.started'),
  source: Source,
  title: z.string().optional(),
  cwd: z.string().optional(),
  model: z.string().optional(),
  /**
   * What follows is the session's whole story from its beginning, re-read from
   * the agent's own records. Anything remembered about it from before is replaced.
   */
  fresh: z.boolean().optional(),
});

export const SessionEnded = z.object({
  ...base,
  type: z.literal('session.ended'),
  stop: StopReason.default('unknown'),
});

/** The agent was held still, or let go again. While held it does nothing new. */
export const SessionPaused = z.object({
  ...base,
  type: z.literal('session.paused'),
  paused: z.boolean(),
});

/** The person asked for something. Every turn is a natural checkpoint. */
export const TurnStarted = z.object({
  ...base,
  type: z.literal('turn.started'),
  prompt: z.string().optional(),
});

export const TurnEnded = z.object({
  ...base,
  type: z.literal('turn.ended'),
  stop: StopReason.default('completed'),
});

export const Message = z.object({
  ...base,
  type: z.literal('message'),
  text: z.string(),
});

export const Reasoning = z.object({
  ...base,
  type: z.literal('reasoning'),
  text: z.string(),
});

export const ToolStarted = z.object({
  ...base,
  type: z.literal('tool.started'),
  callId: z.string(),
  /** The agent's own name for the tool, kept for the Engineer lens. */
  name: z.string(),
  kind: ToolKind,
  input: jsonRecord.default({}),
});

export const ToolFinished = z.object({
  ...base,
  type: z.literal('tool.finished'),
  callId: z.string(),
  ok: z.boolean(),
  /** Output, truncated by the connector. Never required for translation. */
  output: z.string().optional(),
});

/**
 * Output that arrived while the tool is still running. Optional: agents that
 * only report at the end skip it, and the scene simply fills in all at once.
 */
export const ToolProgress = z.object({
  ...base,
  type: z.literal('tool.progress'),
  callId: z.string(),
  /** The new text since the last progress event, not the whole output. */
  output: z.string(),
});

/** The agent is blocked until someone decides. */
export const ApprovalRequested = z.object({
  ...base,
  type: z.literal('approval.requested'),
  approvalId: z.string(),
  callId: z.string().optional(),
  name: z.string(),
  kind: ToolKind,
  input: jsonRecord.default({}),
});

export const ApprovalResolved = z.object({
  ...base,
  type: z.literal('approval.resolved'),
  approvalId: z.string(),
  /** `expired`: nobody answered here in time, so the question went back to the agent's own prompt. */
  decision: z.enum(['approved', 'denied', 'edited', 'expired']),
  by: z.enum(['user', 'policy', 'host']),
});

export const SubagentStarted = z.object({
  ...base,
  type: z.literal('subagent.started'),
  agentId: z.string(),
  label: z.string().optional(),
  task: z.string().optional(),
});

export const SubagentEnded = z.object({
  ...base,
  type: z.literal('subagent.ended'),
  agentId: z.string(),
  ok: z.boolean().default(true),
});

export const Usage = z.object({
  ...base,
  type: z.literal('usage'),
  inputTokens: z.number().default(0),
  outputTokens: z.number().default(0),
  cachedTokens: z.number().default(0),
  costUsd: z.number().optional(),
});

export const Notice = z.object({
  ...base,
  type: z.literal('notice'),
  level: z.enum(['info', 'warning', 'error']),
  code: z.string(),
  text: z.string().optional(),
});

/** Everything a connector may emit. */
export const AgentEventInput = z.discriminatedUnion('type', [
  SessionStarted,
  SessionEnded,
  SessionPaused,
  TurnStarted,
  TurnEnded,
  Message,
  Reasoning,
  ToolStarted,
  ToolProgress,
  ToolFinished,
  ApprovalRequested,
  ApprovalResolved,
  SubagentStarted,
  SubagentEnded,
  Usage,
  Notice,
]);
/** What connectors hand to the engine (defaults not yet applied). */
export type AgentEventInput = z.input<typeof AgentEventInput>;

/** An event after the engine validated it and gave it a place in the log. */
export type AgentEvent = z.output<typeof AgentEventInput> & {
  /** Position in the session's append-only log, starting at 1. */
  seq: number;
};

export type EventOf<T extends AgentEvent['type']> = Extract<AgentEvent, { type: T }>;

/** `Omit` that keeps each member of a union separate. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
