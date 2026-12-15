import {
  CONTROL,
  type Connector,
  type ConnectorContext,
  type ControlOptions,
  HookControl,
  type HookDialect,
  type HookFeed,
  type LineFeed,
} from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { PiSession, toolKind } from './session';

export * from './session';

/** `…/sessions/--home-me-shop--/2026-12-15T04-00-00-000Z_<uuid>.jsonl` → the uuid, or the whole name. */
export function identify(file: string): string | undefined {
  const name = /[\\/]sessions[\\/][^\\/]+[\\/]([^\\/]+)\.jsonl$/.exec(file)?.[1];
  if (!name) return undefined;
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(name)?.[0] ?? name;
}

/**
 * What AIView's extension for Pi sends before every tool, and how it is
 * answered. Pi never asks the person on its own, so there is only "before".
 */
export const piDialect: HookDialect = {
  read(body) {
    const input = (body ?? {}) as {
      event?: string;
      sessionId?: string;
      sessionFile?: string;
      cwd?: string;
      toolName?: string;
      toolCallId?: string;
      input?: Record<string, unknown>;
    };
    const sessionId =
      (typeof input.sessionFile === 'string' ? identify(input.sessionFile) : undefined) ??
      input.sessionId;
    if (input.event !== 'tool_call' || !sessionId || !input.toolName) return undefined;
    return {
      sessionId,
      name: input.toolName,
      kind: toolKind(input.toolName),
      input: input.input ?? {},
      callId: input.toolCallId,
      cwd: input.cwd,
      moment: 'before',
    };
  },
  allow: () => ({ block: false }),
  deny: (_ask, why) => ({ block: true, reason: why }),
};

/**
 * The extension waits with Node's `fetch`, which gives up after five minutes.
 * A question is handed back before that, so it never hangs on the screen.
 */
export const PI_HOLD_MS = 4 * 60_000;

/**
 * Shows Pi sessions by reading the files under `~/.pi/agent/sessions`.
 *
 * With `hooks`, and once the person has let AIView add its extension to Pi, it
 * can also stop what must not happen, ask first before what is hard to undo,
 * and pause. Until then it only watches.
 */
export function pi(feed: LineFeed, hooks?: HookFeed, options?: ControlOptions): Connector {
  const sessions = new Map<string, PiSession>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  let unhook: (() => void | Promise<void>) | undefined;
  let control: HookControl | undefined;
  return {
    id: 'pi',
    name: 'Pi',
    get capabilities() {
      return hooks?.connected() ? CONTROL : NO_CAPABILITIES;
    },
    start(context: ConnectorContext) {
      if (hooks) {
        control = new HookControl(context, piDialect, { holdMs: PI_HOLD_MS, ...options });
        unhook = hooks.subscribe((call) => control!.handle(call));
      }
      unsubscribe = feed.subscribe(({ file, lines, start }) => {
        const sessionId = identify(file);
        if (!sessionId) return;
        let session = sessions.get(file);
        if (!session || start) {
          session = new PiSession(sessionId, start);
          sessions.set(file, session);
        }
        for (const line of lines) for (const event of session.feed(line)) context.emit(event);
      });
    },
    async stop() {
      control?.release();
      await unhook?.();
      await unsubscribe?.();
      sessions.clear();
    },
    async command(command) {
      return control?.command(command) ?? { ok: false, error: 'unsupported' };
    },
  };
}
