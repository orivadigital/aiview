import type { Engine } from '@aiview/engine';
import {
  createNarrator,
  type Keep,
  listModels,
  type NarratorSettings,
  type ProviderId,
  type ProviderNarrator,
  resolve,
  type Send,
} from '@aiview/narrator';
import type { NarratorDesk } from '@aiview/ui';
import { invoke } from '@tauri-apps/api/core';

interface Reply {
  status: number;
  body: string;
}

/**
 * Sends a provider request through the native side, which adds the person's
 * key from the system keychain. The key is never in this window.
 */
function nativeSend(provider: ProviderId): Send {
  return async (input, init) => {
    const request = new Request(input, init);
    const headers: Record<string, string> = {};
    request.headers.forEach((value, name) => {
      headers[name] = value;
    });
    const body = request.method === 'GET' ? undefined : await request.text();
    const reply = await invoke<Reply>('provider_send', {
      provider,
      url: request.url,
      method: request.method,
      headers,
      body,
    });
    return new Response(reply.body, {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  };
}

/** Keys held by the shell. In the desktop app that is the system keychain. */
export interface Keys {
  has(provider: ProviderId): Promise<boolean>;
  set(provider: ProviderId, key: string): Promise<void>;
  forget(provider: ProviderId): Promise<void>;
  send(provider: ProviderId): Send;
}

export const nativeKeys: Keys = {
  has: (provider) => invoke<boolean>('key_has', { provider }),
  set: (provider, key) => invoke('key_set', { provider, key }),
  forget: (provider) => invoke('key_forget', { provider }),
  send: nativeSend,
};

const SAVED = 'aiview.narrator.settings';

/**
 * Runs the narrator the person set up and keeps the settings screen informed.
 * Choices live in the window's storage; keys do not.
 */
export function narratorDesk(engine: Engine, keys: Keys, keep: Keep = localStorage): NarratorDesk {
  const listeners = new Set<() => void>();
  let settings: NarratorSettings | undefined;
  let narrator: ProviderNarrator | undefined;
  let state = narrator?.state();
  const tell = () => {
    for (const listener of listeners) listener();
  };

  const use = (next: NarratorSettings | undefined) => {
    settings = next;
    narrator = next
      ? createNarrator({
          settings: next,
          send: keys.send(next.provider),
          keep,
          onChange: (changed) => {
            state = changed;
            tell();
          },
        })
      : undefined;
    state = narrator?.state();
    engine.narrateWith(narrator);
    tell();
  };

  try {
    const raw = keep.getItem(SAVED);
    if (raw) use(JSON.parse(raw) as NarratorSettings);
  } catch {
    // Unreadable settings mean explanations are off until set up again.
  }

  return {
    settings: () => settings,
    save(next) {
      if (next) keep.setItem(SAVED, JSON.stringify(next));
      else keep.removeItem(SAVED);
      use(next);
    },
    hasKey: (provider) => (provider === 'local' ? Promise.resolve(true) : keys.has(provider)),
    setKey: keys.set,
    forgetKey: keys.forget,
    models: (draft) => listModels(resolve(draft), keys.send(draft.provider)),
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
