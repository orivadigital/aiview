import type { NarratorSettings, NarratorState, ProviderId } from '@aiview/narrator';

/**
 * What the settings screen needs from the shell it runs in: somewhere to keep
 * the person's choices, somewhere safe to put a key, and a way to try them out.
 * The interface never sees a saved key again; it can only ask whether one is there.
 */
export interface NarratorDesk {
  /** The current choices, or nothing when explanations by a model are off. */
  settings(): NarratorSettings | undefined;
  /** Saves the choices and starts using them. Nothing turns explanations off. */
  save(settings: NarratorSettings | undefined): void;
  hasKey(provider: ProviderId): Promise<boolean>;
  setKey(provider: ProviderId, key: string): Promise<void>;
  forgetKey(provider: ProviderId): Promise<void>;
  /** Asks the provider which models it offers. Fails with the provider's reason when it will not answer. */
  models(settings: NarratorSettings): Promise<string[]>;
  /** Today's usage and any trouble, when a narrator is running. */
  state(): NarratorState | undefined;
  subscribe(listener: () => void): () => void;
}
