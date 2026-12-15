import type { Connector, ConnectorContext, FileFeed } from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { GeminiSession } from './session';

export * from './session';

/** `…/.gemini/tmp/<project>/chats/session-2026-12-15T04-00-abc123.json` */
export function identify(file: string): string | undefined {
  return /[\\/]chats[\\/](session-[^\\/]+)\.json$/.exec(file)?.[1];
}

/**
 * Shows Gemini CLI sessions by reading the session files under
 * `~/.gemini/tmp/<project>/chats`. It only watches.
 */
export function gemini(feed: FileFeed): Connector {
  const sessions = new Map<string, GeminiSession>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  return {
    id: 'gemini',
    name: 'Gemini CLI',
    capabilities: NO_CAPABILITIES,
    start(context: ConnectorContext) {
      unsubscribe = feed.subscribe(({ file, text }) => {
        const name = identify(file);
        if (!name) return;
        let session = sessions.get(file);
        if (!session) {
          session = new GeminiSession(file, name);
          sessions.set(file, session);
        }
        for (const event of session.read(text)) context.emit(event);
      });
    },
    async stop() {
      await unsubscribe?.();
      sessions.clear();
    },
  };
}
