import type { Connector, ConnectorContext, LineFeed } from '@aiview/engine';
import { NO_CAPABILITIES, type Source } from '@aiview/protocol';
import { AcpLog } from './log';

export * from './log';
export * from './session';

export interface AcpLogOptions {
  /** Connector id, e.g. `grok`. */
  id: string;
  name: string;
  source: Source;
  /** Which session a file belongs to, and where it runs. `undefined` to leave the file alone. */
  identify(file: string): { sessionId: string; cwd?: string } | undefined;
}

/**
 * Shows any agent that keeps a log of its Agent Client Protocol session on
 * disk. It only watches.
 */
export function acpLog(feed: LineFeed, options: AcpLogOptions): Connector {
  const logs = new Map<string, AcpLog>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  return {
    id: options.id,
    name: options.name,
    capabilities: NO_CAPABILITIES,
    start(context: ConnectorContext) {
      unsubscribe = feed.subscribe(({ file, lines, start }) => {
        const found = options.identify(file);
        if (!found) return;
        let log = logs.get(file);
        if (!log || start) {
          log = new AcpLog(found.sessionId, options.source, { cwd: found.cwd, fresh: start });
          logs.set(file, log);
        }
        for (const line of lines) for (const event of log.feed(line)) context.emit(event);
      });
    },
    async stop() {
      await unsubscribe?.();
      logs.clear();
    },
  };
}

/** `…/.grok/sessions/<folder, url-encoded>/<session>/updates.jsonl` */
export function identifyGrok(file: string): { sessionId: string; cwd?: string } | undefined {
  const parts = file.split(/[\\/]/);
  if (parts.at(-1) !== 'updates.jsonl' || parts.length < 3) return undefined;
  const sessionId = parts.at(-2)!;
  let cwd: string | undefined;
  try {
    cwd = decodeURIComponent(parts.at(-3)!);
  } catch {
    cwd = undefined;
  }
  return { sessionId, cwd: cwd && /[\\/]/.test(cwd) ? cwd : undefined };
}

/**
 * Shows Grok Build sessions (xAI's coding agent). Grok Build records each
 * session as a log of ACP updates under `~/.grok/sessions`.
 */
export function grokBuild(feed: LineFeed): Connector {
  return acpLog(feed, {
    id: 'grok',
    name: 'Grok Build',
    source: { connector: 'grok', agent: 'Grok Build' },
    identify: identifyGrok,
  });
}
