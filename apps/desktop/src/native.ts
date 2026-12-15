import type { LineBatch, LineFeed } from '@aiview/connector-claude-code';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = () => '__TAURI_INTERNALS__' in window;

interface NativeBatch extends LineBatch {
  connector: string;
}

/** Transcript lines for one connector, as followed by the Rust watcher. */
export function nativeLines(connector: string): LineFeed {
  return {
    subscribe(listener) {
      const stop = listen<NativeBatch>('aiview://lines', (event) => {
        if (event.payload.connector === connector) listener(event.payload);
      });
      // Listen first, then ask the watcher to start, so no line is missed.
      void stop.then(() => invoke('watch', { connector }));
      return async () => (await stop)();
    },
  };
}
