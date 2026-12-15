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
};
