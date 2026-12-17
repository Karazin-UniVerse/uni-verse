import { STORAGE_KEYS, type StorageKey } from '../constants/storage.ts';
import { safeLocalStorage } from './storage.ts';

/**
 * Checks whether an active user session exists in local storage.
 * Works safely in both client (browser) and SSR environments.
 */
export function isLoggedIn(
  storage: { getItem: (key: StorageKey) => string | null } = safeLocalStorage,
): boolean {
  return storage.getItem(STORAGE_KEYS.IS_LOGGED_IN) === 'true';
}
