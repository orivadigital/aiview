import {
  CONTROL,
  type Connector,
  type ConnectorContext,
  type ControlOptions,
  type FileFeed,
  HookControl,
  type HookDialect,
  type HookFeed,
} from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';
import { GeminiSession, toolKind } from './session';

export * from './session';

/** `…/.gemini/tmp/<project>/chats/session-2026-12-15T04-00-abc123.json` */
export function identify(file: string): string | undefined {
  return /[\\/]chats[\\/](session-[^\\/]+)\.json$/.exec(file)?.[1];
}

/**
 * Gemini CLI's `BeforeTool` hook: one moment, before every tool, answered
 * with `allow` or `deny`. There is no separate "about to ask the person".
 */
export const geminiDialect: HookDialect = {
  read(body) {
    const input = (body ?? {}) as {
      hook_event_name?: string;
      session_id?: string;
      tool_name?: string;
      tool_input?: Record<string, unknown>;
      cwd?: string;
    };
    if (input.hook_event_name !== 'BeforeTool' || !input.session_id || !input.tool_name)
      return undefined;
    return {
      sessionId: input.session_id,
      name: input.tool_name,
      kind: toolKind(input.tool_name),
      input: input.tool_input ?? {},
      cwd: input.cwd,
      moment: 'before',
    };
  },
  allow: () => ({ decision: 'allow' }),
  deny: (_ask, why) => ({ decision: 'deny', reason: why }),
};

/**
 * Shows Gemini CLI sessions by reading the session files under
 * `~/.gemini/tmp/<project>/chats`.
 *
 * With `hooks`, and once the person has let AIView add itself to Gemini CLI's
 * settings, it can also stop what must not happen, ask first before what is
 * hard to undo, and pause. Until then it only watches.
 */
export function gemini(feed: FileFeed, hooks?: HookFeed, options?: ControlOptions): Connector {
  const sessions = new Map<string, GeminiSession>();
  let unsubscribe: (() => void | Promise<void>) | undefined;
  let unhook: (() => void | Promise<void>) | undefined;
  let control: HookControl | undefined;
  return {
    id: 'gemini',
    name: 'Gemini CLI',
    get capabilities() {
      return hooks?.connected() ? CONTROL : NO_CAPABILITIES;
    },
    start(context: ConnectorContext) {
      if (hooks) {
        control = new HookControl(context, geminiDialect, options);
        unhook = hooks.subscribe((call) => control!.handle(call));
      }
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
