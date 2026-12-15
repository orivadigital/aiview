import type { Connector, ConnectorContext, LineFeed } from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { CodexRollout } from './rollout';

export * from './rollout';

/** `…/sessions/2026/12/15/rollout-2026-12-15T01-02-03-<uuid>.jsonl` → the uuid, or the whole name. */
export function identify(file: string): string | undefined {
  const name = /rollout-([^\\/]+)\.jsonl$/.exec(file)?.[1];
  if (!name) return undefined;
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(name)?.[0] ?? name;
}

/**
 * Shows OpenAI Codex sessions (the CLI, the IDE extension and the app all
 * write the same files) by reading the rollouts under `~/.codex/sessions`.
 * It only watches.
 */
export function codex(feed: LineFeed): Connector {
  const rollouts = new Map<string, CodexRollout>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  return {
    id: 'codex',
    name: 'Codex',
    capabilities: NO_CAPABILITIES,
    start(context: ConnectorContext) {
      unsubscribe = feed.subscribe(({ file, lines, start }) => {
        const sessionId = identify(file);
        if (!sessionId) return;
        let rollout = rollouts.get(file);
        if (!rollout || start) {
          rollout = new CodexRollout(sessionId, start);
          rollouts.set(file, rollout);
        }
        for (const line of lines) for (const event of rollout.feed(line)) context.emit(event);
      });
    },
    async stop() {
      await unsubscribe?.();
      rollouts.clear();
    },
  };
}
