import type { Locale } from '@aiview/engine';
import type { Beat, Lens, SessionSummary, SessionView } from '@aiview/protocol';
import { create } from 'zustand';
import type { AiviewClient, ClientUpdate } from './client';

export type Theme = 'system' | 'light' | 'dark';

interface State {
  sessions: SessionSummary[];
  views: Record<string, SessionView>;
  selected: string | undefined;
  lens: Lens;
  theme: Theme;
  locale: Locale;
  /** When set, the stage shows the selected session as it was at this moment. */
  past: SessionView | undefined;
  /** Every agent at once, instead of one up close. */
  overview: boolean;
  showOverview(): void;
  select(id: string): void;
  setLens(lens: Lens): void;
  setTheme(theme: Theme): void;
  setLocale(locale: Locale): void;
  setPast(view: SessionView | undefined): void;
  apply(update: ClientUpdate): void;
}

const saved = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  try {
    const value = globalThis.localStorage?.getItem(`aiview.${key}`) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
};
const save = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(`aiview.${key}`, value);
  } catch {
    // Preferences are a nicety; a locked-down webview may refuse storage.
  }
};

const systemLocale = (): Locale =>
  globalThis.navigator?.language?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';

export const useAiview = create<State>((set) => ({
  sessions: [],
  views: {},
  selected: undefined,
  lens: saved('lens', ['explorer', 'builder', 'engineer'], 'explorer'),
  theme: saved('theme', ['system', 'light', 'dark'], 'system'),
  locale: saved('locale', ['en', 'pt-BR'], systemLocale()),
  past: undefined,
  overview: false,
  showOverview: () => set({ overview: true, past: undefined }),
  select: (selected) => set({ selected, past: undefined, overview: false }),
  setLens: (lens) => {
    save('lens', lens);
    set({ lens });
  },
  setTheme: (theme) => {
    save('theme', theme);
    set({ theme });
  },
  setLocale: (locale) => {
    save('locale', locale);
    set({ locale });
  },
  setPast: (past) => set({ past }),
  apply: (update) =>
    set((state) => {
      const views = { ...state.views };
      for (const delta of update.deltas) {
        const previous = views[delta.view.id];
        views[delta.view.id] = {
          ...delta.view,
          beats: mergeBeats(previous?.beats ?? [], delta.beats),
        };
      }
      // The first agent to need you, or simply the first to appear, takes the stage.
      const selected =
        state.selected && views[state.selected]
          ? state.selected
          : (pickFirst(update.sessions) ?? state.selected);
      return { sessions: update.sessions, views, selected };
    }),
}));

function pickFirst(sessions: SessionSummary[]): string | undefined {
  return (
    sessions.find((s) => s.status === 'needs_you') ??
    sessions.find((s) => s.status === 'working') ??
    sessions[0]
  )?.id;
}

/** Changed beats replace their old selves in place; new ones go at the end. Untouched beats keep their identity. */
export function mergeBeats(current: Beat[], changed: Beat[]): Beat[] {
  if (changed.length === 0) return current;
  const index = new Map<string, number>();
  for (let i = Math.max(0, current.length - 256); i < current.length; i++)
    index.set(current[i]!.id, i);
  const next = current.slice();
  for (const beat of changed) {
    const at = index.get(beat.id);
    if (at === undefined) {
      index.set(beat.id, next.length);
      next.push(beat);
    } else {
      next[at] = beat;
    }
  }
  return next;
}

/** Connects a client to the store. Returns a function that disconnects. */
export function connect(client: AiviewClient): () => void {
  return client.subscribe((update) => useAiview.getState().apply(update));
}
