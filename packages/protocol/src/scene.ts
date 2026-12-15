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
}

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
