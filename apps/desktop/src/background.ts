import type { Engine, Locale } from '@aiview/engine';
import { type AppDesk, t } from '@aiview/ui';
import { invoke } from '@tauri-apps/api/core';

/** The installed app keeps running with its window closed; the person decides whether it starts with the computer. */
export const nativeApp: AppDesk = {
  async status() {
    const now = await invoke<{ stays: boolean; autostart: boolean }>('background_status');
    return { available: true, ...now };
  },
  setAutostart: (on) => invoke('background_autostart', { on }),
};

/** The same screen in a plain browser: it can be looked at, and says it needs the app. */
export const previewApp: AppDesk = {
  status: async () => ({ available: false, stays: true, autostart: false }),
  setAutostart: async () => {},
};

/** The tray menu speaks the person's language. Only the window knows which one that is. */
export const labelTray = (locale: Locale) =>
  void invoke('background_labels', {
    open: t(locale, 'tray.open'),
    quit: t(locale, 'tray.quit'),
  }).catch(() => {});

/**
 * When an agent starts waiting for the person, a window that was closed comes
 * back. Without this, an agent that asked AIView would wait on a question
 * nobody can see.
 */
export function comeBackWhenNeeded(engine: Engine): void {
  let waiting = 0;
  engine.subscribe(({ sessions }) => {
    const now = sessions.reduce((sum, session) => sum + session.approvals, 0);
    if (now > waiting) void invoke('background_needs_you').catch(() => {});
    waiting = now;
  });
}
