import type { FileFeed, FileSnapshot, LineBatch, LineFeed } from '@aiview/engine';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = () => '__TAURI_INTERNALS__' in window;

/** Hands a web link to the person's own browser. The Rust side refuses anything else. */
export function openLink(url: string): void {
  void invoke('open_link', { url }).catch(() => {});
}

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

/** Files an agent rewrites in place, handed over whole each time they change. */
export function nativeFiles(connector: string): FileFeed {
  return {
    subscribe(listener) {
      const stop = listen<FileSnapshot & { connector: string }>('aiview://files', (event) => {
        if (event.payload.connector === connector) listener(event.payload);
      });
      void stop.then(() => invoke('watch', { connector }));
      return async () => (await stop)();
    },
  };
}
