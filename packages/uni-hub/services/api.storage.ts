import { isBrowser } from '@uni-hub/utils/browser';

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }

    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }

    return null;
  } catch {
    return null;
  }
}

export const safeStorage = {
  getItem(key: string): string | null {
    try {
      const storage = getStorage();

      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): boolean {
    try {
      const storage = getStorage();

      if (!storage) {
        return false;
      }

      storage.setItem(key, value);

      return true;
    } catch {
      return false;
    }
  },
  removeItem(key: string): boolean {
    try {
      const storage = getStorage();

      if (!storage) {
        return false;
      }

      storage.removeItem(key);

      return true;
    } catch {
      return false;
    }
  },
};

function trimTrailingSlashes(value: string): string {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }

  return value.slice(0, end);
}

const SERVER_API_BASE_URL = trimTrailingSlashes(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
);

export const API_BASE_URL = isBrowser ? '/api' : SERVER_API_BASE_URL;
