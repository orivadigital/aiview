import type { Engine, SessionStore } from '@aiview/engine';
import type { AgentEvent } from '@aiview/protocol';
import { invoke } from '@tauri-apps/api/core';

/** One write at a time, in the order asked: a reset must never overtake the lines before it. */
let queue: Promise<unknown> = Promise.resolve();
const inOrder = (command: string, args: Record<string, unknown>) => {
  queue = queue
    .then(() => invoke(command, args))
    .catch((error) => console.warn('could not save a session', error));
};

/** Session logs kept in the app's data folder by the native side, one file per session. */
export const nativeStore: SessionStore = {
  append(sessionId, events) {
    inOrder('store_append', {
      session: sessionId,
      lines: events.map((event) => JSON.stringify(event)),
    });
  },
  reset(sessionId) {
    inOrder('store_reset', { session: sessionId });
  },
};

/** Brings back the sessions kept from earlier runs, before the connectors start. */
export async function restoreSessions(engine: Engine): Promise<void> {
  const kept = await invoke<{ lines: string[] }[]>('store_load');
  for (const { lines } of kept) {
    const events: AgentEvent[] = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line) as AgentEvent);
      } catch {
        // A line cut short by a crash loses one event, not the session.
      }
    }
    const id = events[0]?.sessionId;
    if (id?.includes(':')) engine.restore(id.slice(0, id.indexOf(':')), events);
  }
}
