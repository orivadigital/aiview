import { LOGIN_IDS, type LoginId } from '@aiview/narrator';
import type { Keys } from './narrator';

/**
 * Stands in for the system keychain when the interface runs in a plain
 * browser (development, screenshots). It keeps nothing and sends nothing: a
 * browser tab is no place for a key.
 */
export const previewKeys: Keys = {
  has: async () => false,
  set: async () => {
    throw new Error('Keys can only be saved in the installed app.');
  },
  forget: async () => {},
  send: () => async () => {
    throw new Error('The browser preview does not call providers. Use the installed app.');
  },
  // `?logins=claude-code,codex` pretends those apps are installed, to see the settings screen.
  found: async () => {
    const named = new URLSearchParams(location.search).get('logins')?.split(',') ?? [];
    return LOGIN_IDS.filter((id): id is LoginId => named.includes(id));
  },
  run: async () => {
    throw new Error('The browser preview does not run agent apps. Use the installed app.');
  },
};
