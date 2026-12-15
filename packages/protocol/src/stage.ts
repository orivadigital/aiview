import type { Phrase, RiskTier } from './view';

/**
 * A stage is a whole session seen from the angle of one kind of work: the app
 * being built as a map, a research as its sources, a risky afternoon as a
 * ledger. Scenes show one action; stages show what the actions add up to.
 *
 * A stage is only present when the session has something to put on it, so it
 * appears on its own when the work turns that way.
 */
export type Stage =
  | KitchenStage
  | ResearchStage
  | PlanStage
  | DataStage
  | AutomationStage
  | DesignStage
  | MediaStage
  | GameStage
  | SecurityStage
  | CrewStage;

export type StageType = Stage['type'];

/** What happened to something over the session. */
export type Touch = 'new' | 'changed' | 'seen' | 'removed';

export type KitchenArea = 'pages' | 'api' | 'logic' | 'data' | 'look' | 'tests' | 'setup' | 'docs';

export interface KitchenItem {
  file: string;
  /** The short name a person knows it by: an address, a component, a file name. */
  label: string;
  role: Phrase;
  touch: Touch;
  /** How many times the agent worked on it. */
  times: number;
  /** The agent is on it right now. */
  active: boolean;
  /** The latest beat about it, to jump to. */
  beatId: string;
}

/** The app being built, as the parts it is made of. */
export interface KitchenStage {
  type: 'kitchen';
  stations: { area: KitchenArea; items: KitchenItem[] }[];
  made: number;
  changed: number;
  removed: number;
}

export interface ResearchPage {
  title: string;
  url: string;
  /** The agent opened and read it, rather than only seeing it among results. */
  read: boolean;
  /** The start of what it says. */
  excerpt?: string;
  beatId: string;
}

/** A research, as what was asked and where the answers came from. */
export interface ResearchStage {
  type: 'research';
  questions: { query: string; results: number; beatId: string }[];
  sources: { site: string; pages: ResearchPage[] }[];
  read: number;
  found: number;
}

export interface PlanStageStep {
  text: string;
  status: 'todo' | 'doing' | 'done';
  /** Actions taken while this step was the one in progress. */
  actions: number;
}

/** The agent's plan and how far along it is. */
export interface PlanStage {
  type: 'plan';
  steps: PlanStageStep[];
  done: number;
  /** How many times the agent rewrote its plan. */
  revisions: number;
  beatId: string;
}

export interface DataColumn {
  name: string;
  kind: string;
  key?: boolean;
}

export interface DataTable {
  name: string;
  columns: DataColumn[];
  file?: string;
  touch: Touch;
  beatId: string;
}

/** The information the app keeps: its tables and what was done to them. */
export interface DataStage {
  type: 'data';
  tables: DataTable[];
  actions: {
    kind: 'read' | 'write' | 'shape' | 'migrate';
    text: string;
    table?: string;
    beatId: string;
  }[];
}

export interface AutomationFlow {
  name: string;
  file?: string;
  triggers: { kind: 'push' | 'pull_request' | 'schedule' | 'manual' | 'event'; detail?: string }[];
  steps: string[];
  touch: Touch;
  beatId: string;
}

/** Things set up to run on their own: when they start and what they do. */
export interface AutomationStage {
  type: 'automations';
  flows: AutomationFlow[];
}

/** How the thing looks: its colours, its type, the pieces of interface. */
export interface DesignStage {
  type: 'design';
  colors: { value: string; uses: number }[];
  fonts: string[];
  pieces: { name: string; file: string; touch: Touch; beatId: string }[];
}

export interface MediaItem {
  file: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  touch: Touch;
  beatId: string;
}

/** Pictures, sound and video the agent made, changed or removed. */
export interface MediaStage {
  type: 'media';
  items: MediaItem[];
}

/** A game being built: its screens, the things in it, how it is played. */
export interface GameStage {
  type: 'game';
  engine: string;
  scenes: string[];
  things: string[];
  controls: ('keyboard' | 'mouse' | 'touch' | 'gamepad')[];
  assets: number;
  beatId: string;
}

export interface SecurityEvent {
  beatId: string;
  tier: RiskTier;
  reasons: string[];
  phrase: Phrase;
  /** It was stopped before it happened. */
  blocked: boolean;
}

/** Everything in the session that reached beyond safe, local, undoable work. */
export interface SecurityStage {
  type: 'security';
  /** How many actions fell in each tier, 1 to 4. */
  tiers: [number, number, number, number];
  events: SecurityEvent[];
  /** Files that hold passwords or keys and were touched. */
  secrets: string[];
  /** Places on the internet the session talked to. */
  sites: string[];
  /** Outside code brought into the project. */
  installs: string[];
  blocked: number;
}

export interface CrewMember {
  /** Absent for the main agent. */
  agentId?: string;
  label?: string;
  task?: string;
  status: 'working' | 'done' | 'failed';
  actions: number;
  /** The last thing it did. */
  last?: Phrase;
  beatId?: string;
}

/** An agent and the helpers it started, side by side. */
export interface CrewStage {
  type: 'crew';
  members: CrewMember[];
}
