import type { Phrase } from './view';

/**
 * A scene is what an action looks like. The headline of a beat says what
 * happened in words; the scene shows it: the code that was written, the tests
 * as they pass and fail, the page that was opened.
 *
 * Scenes are built by the engine from the tool call and its output, so every
 * agent gets the same visuals without its connector knowing they exist.
 */
export type Scene = CodeScene | TestsScene | BrowserScene | TerminalScene | PlanScene | FindScene;

export interface CodeLine {
  /** Line number in the file, when known. */
  n?: number;
  text: string;
  mark?: 'add' | 'del';
}

/** A file being created, changed, read or removed. */
export interface CodeScene {
  type: 'code';
  /** Path as shown to the person (relative to the project when inside it). */
  file: string;
  /** Lowercase language id, e.g. `typescript`. `text` when unknown. */
  language: string;
  action: 'created' | 'changed' | 'read' | 'deleted';
  /** What this file is for, in plain words. */
  role: Phrase;
  /** Named things the file defines: functions, components, tables. */
  outline: string[];
  lines: CodeLine[];
  /** Lines that exist but were left out of `lines`. */
  more: number;
  added: number;
  removed: number;
}

export interface TestCase {
  name: string;
  file?: string;
  status: 'pass' | 'fail' | 'skip';
  /** Set when this row stands for a whole file of tests rather than one. */
  count?: number;
  /** Why it failed, as the test runner said it. */
  message?: string;
  /** The same reason in plain words, when the runner's wording is one we recognize. */
  reason?: Phrase;
}

/** A test run. Fills in while the run is still going when the agent streams output. */
export interface TestsScene {
  type: 'tests';
  runner?: string;
  state: 'running' | 'passed' | 'failed';
  passed: number;
  failed: number;
  skipped: number;
  durationMs?: number;
  cases: TestCase[];
}

export interface WebResult {
  title: string;
  url: string;
  site: string;
  snippet?: string;
  /** The agent went on to open this result. */
  opened?: boolean;
}

/** One piece of a page, as a reader would lay it out. */
export type PageBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: string[][] };

/** A web search or a page the agent opened. */
export interface BrowserScene {
  type: 'browser';
  mode: 'search' | 'page';
  query?: string;
  url?: string;
  site?: string;
  title?: string;
  results: WebResult[];
  /** The start of what the page says. */
  excerpt?: string;
  /** What the agent read on the page, laid out for reading. */
  blocks: PageBlock[];
  /** Characters of the page left out of `blocks`. */
  more: number;
  state: 'loading' | 'done' | 'failed';
}

/** A command and what it printed. */
export interface TerminalScene {
  type: 'terminal';
  command: string;
  /** The last lines printed. */
  output: string[];
  /** Lines printed before the ones kept in `output`. */
  more: number;
  state: 'running' | 'ok' | 'failed';
}

export interface PlanStep {
  text: string;
  status: 'todo' | 'doing' | 'done';
}

/** The agent's own to-do list. */
export interface PlanScene {
  type: 'plan';
  steps: PlanStep[];
}

export interface FindMatch {
  file: string;
  line?: number;
  text?: string;
}

/** A search inside the project and where it landed. */
export interface FindScene {
  type: 'find';
  query: string;
  matches: FindMatch[];
  /** Matches found beyond the ones listed. */
  more: number;
  state: 'running' | 'done';
}

/**
 * An explanation written for a person by a narrator (a model the person chose).
 * It is never part of the event log: it is asked for when a scene is looked at,
 * in the language of whoever is looking.
 */
export interface Narration {
  /** What this does, in two or three plain sentences. */
  summary: string;
  notes: NarrationNote[];
}

export interface NarrationNote {
  text: string;
  /** For code: first and last position in the scene's `lines`, counted from 1. */
  lines?: [from: number, to: number];
  /** For test runs: the name of the test this note is about. */
  test?: string;
  /** For a failed test: why it failed, in plain words. */
  why?: string;
}
