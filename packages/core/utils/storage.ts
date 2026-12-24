import type { StorageKey } from '../constants/storage.ts';

export class SafeStorage {
  private readonly getStorage: () => Storage | undefined;

  constructor(getStorage: () => Storage | undefined) {
    this.getStorage = getStorage;
  }

  getItem(key: StorageKey): string | null {
    try {
      const storage = this.getStorage();

      if (!storage) {
        return null;
      }

      return storage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: StorageKey, value: string): boolean {
    try {
      const storage = this.getStorage();

      if (!storage) {
        return false;
      }

      storage.setItem(key, value);

      return true;
    } catch {
      return false;
    }
  }

  removeItem(key: StorageKey): boolean {
    try {
      const storage = this.getStorage();

      if (!storage) {
        return false;
      }

      storage.removeItem(key);

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Returns the parsed value, or null when the item is missing or is not valid JSON.
   * Stored data is untrusted, so callers validate its shape.
   */
  getJson(key: StorageKey): unknown {
    const raw = this.getItem(key);

    if (raw === null) {
      return null;
    }

    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  setJson(key: StorageKey, value: unknown): boolean {
    try {
      return this.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
  }
}

export const safeLocalStorage = new SafeStorage(() => globalThis.localStorage);
export const safeSessionStorage = new SafeStorage(() => globalThis.sessionStorage);
