import type { Source, StopReason, ToolKind } from './events';
import type { Scene } from './scene';
import type { Stage } from './stage';

/**
 * The three lenses show the same work at different resolutions.
 * - explorer: plain language, for anyone
 * - builder: plus the concrete things touched (files, commands, sites)
 * - engineer: plus the raw payloads exactly as the agent sent them
 */
export type Lens = 'explorer' | 'builder' | 'engineer';
export const LENSES: readonly Lens[] = ['explorer', 'builder', 'engineer'];

/** What sort of work is happening. Drives the "now" line and the beat glyphs. */
export type WorkType =
  | 'planning'
  | 'thinking'
  | 'reading'
  | 'searching'
  | 'editing'
  | 'running'
  | 'browsing'
  | 'delegating'
  | 'asking'
  | 'talking'
  | 'waiting';

/** How much effort went into the current turn, judged from actions, not from prose. */
export type Depth = 'shallow' | 'structured' | 'deep';

/**
 * 1 reversible and local · 2 leaves the machine or costs money ·
 * 3 destructive or privileged · 4 forbidden by policy
 */
export type RiskTier = 1 | 2 | 3 | 4;

export interface Risk {
  tier: RiskTier;
  /** Stable reason codes, e.g. `force_push`. Translated by the UI. */
  reasons: string[];
}

/** A sentence to be rendered in the user's language. */
export interface Phrase {
  key: string;
  params?: Record<string, string | number>;
}

/** A concrete detail shown in the Builder lens. */
export interface Fact {
  label: 'file' | 'command' | 'query' | 'url' | 'site' | 'tool' | 'task' | 'pattern' | 'path';
  value: string;
}

export type BeatStatus = 'running' | 'ok' | 'failed' | 'waiting' | 'blocked';

/**
 * A beat is one thing the agent did, described for a person.
 * Many raw events fold into one beat; similar consecutive beats merge.
 */
export interface Beat {
  id: string;
  /** Seq of the first event that produced this beat. */
  seq: number;
  /** Seq of the latest event folded into this beat. */
  lastSeq: number;
  ts: number;
  endTs?: number;
  kind: WorkType;
  status: BeatStatus;
  phrase: Phrase;
  facts: Fact[];
  risk: Risk;
  /** How many similar actions were merged into this beat. */
  count: number;
  agentId?: string;
  /** What the action looks like. Absent when words are enough. */
  scene?: Scene;
  /** Free text written by the agent or the person (messages, prompts). */
  text?: string;
  /** Engineer lens: tool name, input and output as sent. */
  raw?: { name?: string; toolKind?: ToolKind; input?: unknown; output?: string };
  /** Tool call ids folded into this beat. */
  callIds: string[];
  /** Set when the beat is something the person did, not the agent. */
  actor?: 'you';
}

/** A moment the session can be viewed from, or (when supported) rewound to. */
export interface Checkpoint {
  id: string;
  seq: number;
  ts: number;
  label?: string;
}

export interface PendingApproval {
  approvalId: string;
  seq: number;
  ts: number;
  phrase: Phrase;
  facts: Fact[];
  risk: Risk;
  scene?: Scene;
  raw: { name: string; input: unknown };
  agentId?: string;
}

export interface SubagentView {
  agentId: string;
  label?: string;
  task?: string;
  status: 'working' | 'done' | 'failed';
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
}

export type SessionStatus = 'working' | 'needs_you' | 'stuck' | 'idle' | 'ended';

/** What a connector lets you do to the agent. The UI only offers what is true. */
export interface Capabilities {
  pause: boolean;
  approve: boolean;
  editInput: boolean;
  steer: boolean;
  rewind: boolean;
}

export const NO_CAPABILITIES: Capabilities = {
  pause: false,
  approve: false,
  editInput: false,
  steer: false,
  rewind: false,
};

/** Everything the UI needs to draw one session. Derived purely from its event log. */
export interface SessionView {
  id: string;
  source: Source;
  title: string;
  cwd?: string;
  model?: string;
  status: SessionStatus;
  /** The person is holding this agent still. */
  paused: boolean;
  /** What the agent is doing right now, in one sentence. */
  now: { kind: WorkType; phrase: Phrase };
  depth: Depth;
  stop?: StopReason;
  beats: Beat[];
  approvals: PendingApproval[];
  subagents: SubagentView[];
  checkpoints: Checkpoint[];
  /** The session seen as kinds of work. Only the ones it has something for. */
  stages: Stage[];
  usage: UsageTotals;
  startedAt: number;
  updatedAt: number;
  lastSeq: number;
  capabilities: Capabilities;
}

/** The light row shown in the list of agents. */
export type SessionSummary = Pick<
  SessionView,
  'id' | 'source' | 'title' | 'status' | 'paused' | 'now' | 'updatedAt' | 'startedAt'
> & { approvals: number };
