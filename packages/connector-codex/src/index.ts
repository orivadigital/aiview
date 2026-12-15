import {
  CONTROL,
  type Connector,
  type ConnectorContext,
  type ControlOptions,
  HookControl,
  type HookFeed,
  type LineFeed,
  preToolUseDialect,
} from '@aiview/engine';
import { NO_CAPABILITIES, type ToolKind } from '@aiview/protocol';
import { CodexRollout, toolKind } from './rollout';

export * from './rollout';

/** `…/sessions/2026/12/15/rollout-2026-12-15T01-02-03-<uuid>.jsonl` → the uuid, or the whole name. */
export function identify(file: string): string | undefined {
  const name = /rollout-([^\\/]+)\.jsonl$/.exec(file)?.[1];
  if (!name) return undefined;
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(name)?.[0] ?? name;
}

/** In its hooks Codex calls every way of running a command `Bash`; elsewhere it uses its own names. */
export const hookToolKind = (name: string): ToolKind =>
  name === 'Bash' ? 'execute' : toolKind(name);

/**
 * Codex hooks use the format Claude Code defined. The session is named after
 * the rollout file, which is also how the records are told apart.
 */
export const codexDialect = () =>
  preToolUseDialect(hookToolKind, (input) =>
    typeof input.transcript_path === 'string' ? identify(input.transcript_path) : undefined,
  );

/**
 * Shows OpenAI Codex sessions (the CLI, the IDE extension and the app all
 * write the same files) by reading the rollouts under `~/.codex/sessions`.
 *
 * With `hooks`, and once the person has let AIView add itself to Codex's
 * hooks, it can also answer permission questions, stop what must not happen,
 * and pause. Until then it only watches.
 */
export function codex(feed: LineFeed, hooks?: HookFeed, options?: ControlOptions): Connector {
  const rollouts = new Map<string, CodexRollout>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  let unhook: (() => void | Promise<void>) | undefined;
  let control: HookControl | undefined;
  return {
    id: 'codex',
    name: 'Codex',
    get capabilities() {
      return hooks?.connected() ? CONTROL : NO_CAPABILITIES;
    },
    start(context: ConnectorContext) {
      if (hooks) {
        control = new HookControl(context, codexDialect(), options);
        unhook = hooks.subscribe((call) => control!.handle(call));
      }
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
      control?.release();
      await unhook?.();
      await unsubscribe?.();
      rollouts.clear();
    },
    async command(command) {
      return control?.command(command) ?? { ok: false, error: 'unsupported' };
    },
  };
}
