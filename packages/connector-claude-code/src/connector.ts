import type { Connector, ConnectorContext } from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { ClaudeCodeTranscript } from './transcript';

/** New lines appended to one transcript file. */
export interface LineBatch {
  file: string;
  lines: string[];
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
 * runs Claude Code underneath. Read-only for now; pausing and approvals arrive
 * with the hooks bridge.
 */
export function claudeCode(feed: LineFeed): Connector {
  const transcripts = new Map<string, ClaudeCodeTranscript>();
  let unsubscribe: (() => void | Promise<void>) | undefined;

  return {
    id: 'claude-code',
    name: 'Claude Code',
    capabilities: NO_CAPABILITIES,
    start(context: ConnectorContext) {
      unsubscribe = feed.subscribe(({ file, lines }) => {
        const identity = identify(file);
        if (!identity) return;
        let transcript = transcripts.get(file);
        if (!transcript) {
          transcript = new ClaudeCodeTranscript(identity.sessionId, identity.agentId);
          transcripts.set(file, transcript);
        }
        for (const line of lines) {
          for (const event of transcript.feed(line)) context.emit(event);
        }
      });
    },
    async stop() {
      await unsubscribe?.();
      transcripts.clear();
    },
  };
}
