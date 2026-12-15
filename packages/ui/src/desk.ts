import type { LoginId, NarratorSettings, NarratorState, ProviderId } from '@aiview/narrator';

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
  /** The agent apps found on this computer whose login explanations can use. */
  logins(): Promise<LoginId[]>;
  /** Asks the provider which models it offers. Fails with the provider's reason when it will not answer. */
  models(settings: NarratorSettings): Promise<string[]>;
  /** Today's usage and any trouble, when a narrator is running. */
  state(): NarratorState | undefined;
  subscribe(listener: () => void): () => void;
}

/** How AIView behaves as a program on this computer. */
export interface AppStatus {
  /** The installed app is running, so these choices can be made at all. */
  available: boolean;
  /** Closing the window keeps AIView running, with an icon in the tray. */
  stays: boolean;
  /** AIView starts with the computer. */
  autostart: boolean;
}

/** What the app screen needs from the shell. Starting with the computer is the person's choice. */
export interface AppDesk {
  status(): Promise<AppStatus>;
  setAutostart(on: boolean): Promise<void>;
}

/** Where control over one kind of agent stands. */
export interface ControlStatus {
  /** Control is possible in this shell at all. */
  available: boolean;
  /** The agent is set up to ask AIView before it acts. */
  connected: boolean;
  /** The file of the agent that connecting changes, shown to the person before they agree. */
  settings: string;
}

/**
 * What the control screen needs from the shell: whether an agent is connected,
 * and a way to connect or disconnect it. Connecting changes a settings file of
 * the agent, so it only ever happens on the person's own click.
 */
export interface ControlDesk {
  agents: { id: string; name: string }[];
  status(agent: string): Promise<ControlStatus>;
  connect(agent: string, on: boolean): Promise<void>;
  /** Ask before anything hard to undo, even where the agent would not have asked. */
  askBeforeRisky(): boolean;
  setAskBeforeRisky(on: boolean): void;
}
