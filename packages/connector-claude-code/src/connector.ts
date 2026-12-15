import type { Connector, ConnectorContext } from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { ClaudeCodeControl, CONTROL, type ControlOptions, type HookFeed } from './control';
import { ClaudeCodeTranscript } from './transcript';

/** New lines appended to one transcript file. */
export interface LineBatch {
  file: string;
  lines: string[];
  /** These lines begin at the first line of the file. */
  start?: boolean;
}

/**
 * Whatever delivers transcript lines: the desktop app's Rust watcher, the
 * Node watcher in `@aiview/connector-claude-code/node`, or a test.
 */
export interface LineFeed {
  subscribe(listener: (batch: LineBatch) => void): () => void | Promise<void>;
}

const SUBAGENT_FILE = /([^\\/]+)[\\/]subagents[\\/]agent-([^\\/]+)\.jsonl$/;
const SESSION_FILE = /([^\\/]+)\.jsonl$/;

/** `…/projects/-Users-me-app/8f3c….jsonl` → session `8f3c…`. */
export function identify(file: string): { sessionId: string; agentId?: string } | undefined {
  const sub = SUBAGENT_FILE.exec(file);
  if (sub) return { sessionId: sub[1]!, agentId: sub[2]! };
  const main = SESSION_FILE.exec(file);
  return main ? { sessionId: main[1]! } : undefined;
}

/**
 * Shows Claude Code sessions without touching Claude Code: it only reads the
 * transcripts Claude Code already keeps. That also covers every harness that
 * runs Claude Code underneath.
 *
 * With `hooks`, and once the person has let AIView add itself to Claude Code's
 * settings, it can also answer permission questions, stop what must not
 * happen, and pause. Until then it only watches.
 */
export function claudeCode(feed: LineFeed, hooks?: HookFeed, options?: ControlOptions): Connector {
  const transcripts = new Map<string, ClaudeCodeTranscript>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  let unhook: (() => void | Promise<void>) | undefined;
  let control: ClaudeCodeControl | undefined;

  return {
    id: 'claude-code',
    name: 'Claude Code',
    get capabilities() {
      return hooks?.connected() ? CONTROL : NO_CAPABILITIES;
    },
    start(context: ConnectorContext) {
      if (hooks) {
        control = new ClaudeCodeControl(context, options);
        unhook = hooks.subscribe((call) => control!.handle(call));
      }
      unsubscribe = feed.subscribe(({ file, lines, start }) => {
        const identity = identify(file);
        if (!identity) return;
        let transcript = transcripts.get(file);
        // A file read again from its first line (after a restart, or rewritten) tells its story anew.
        if (!transcript || start) {
          transcript = new ClaudeCodeTranscript(identity.sessionId, identity.agentId, start);
          transcripts.set(file, transcript);
        }
        for (const line of lines) {
          for (const event of transcript.feed(line)) context.emit(event);
        }
      });
    },
    async stop() {
      control?.release();
      await unhook?.();
      await unsubscribe?.();
      transcripts.clear();
    },
    async command(command) {
      return control?.command(command) ?? { ok: false, error: 'unsupported' };
    },
  };
}
