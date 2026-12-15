import type { Engine, Locale, NarrationAsk, SessionDelta } from '@aiview/engine';
import type {
  Command,
  CommandResult,
  Narration,
  SessionSummary,
  SessionView,
} from '@aiview/protocol';

export interface ClientUpdate {
  sessions: SessionSummary[];
  deltas: SessionDelta[];
}

/**
 * How the interface talks to an engine. Today the engine runs in the same
 * window; the same interface works across a process boundary (an IDE
 * extension host, a remote machine) without the UI changing.
 */
export interface AiviewClient {
  subscribe(listener: (update: ClientUpdate) => void): () => void;
  view(sessionId: string, atSeq?: number): Promise<SessionView | undefined>;
  command(command: Command): Promise<CommandResult>;
  /** Explains one beat in plain words. Absent when no narrator is set up. */
  narrate?(
    sessionId: string,
    beatId: string,
    locale: Locale,
    ask?: NarrationAsk,
  ): Promise<Narration | undefined>;
}

export function localClient(engine: Engine): AiviewClient {
  const narrate: AiviewClient['narrate'] = (sessionId, beatId, locale, ask) =>
    engine.narrate(sessionId, beatId, locale, ask);
  return {
    subscribe(listener) {
      const sent = new Map<string, number>();
      const push = (ids: string[]) => {
        const deltas: SessionDelta[] = [];
        for (const id of ids) {
          const delta = engine.delta(id, sent.get(id) ?? 0);
          if (!delta) continue;
          sent.set(id, delta.view.lastSeq);
          deltas.push(delta);
        }
        listener({ sessions: engine.list(), deltas });
      };
      const unsubscribe = engine.subscribe((update) => push(update.changed));
      push(engine.list().map((session) => session.id));
      return unsubscribe;
    },
    view: async (sessionId, atSeq) => engine.view(sessionId, atSeq),
    command: (command) => engine.command(command),
    // Read each time: a narrator can be set up or removed while the app is open.
    get narrate() {
      return engine.narrates ? narrate : undefined;
    },
  };
}
