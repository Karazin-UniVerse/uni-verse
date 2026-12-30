import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { STORAGE_KEYS } from '../../constants/storage.ts';
import { SafeStorage } from '../storage.ts';

function createMemoryStorage(): Storage {
  const items = new Map<string, string>();

  return {
    get length(): number {
      return items.size;
    },
    clear: (): void => items.clear(),
    getItem: (key: string): string | null => items.get(key) ?? null,
    key: (index: number): string | null => [...items.keys()][index] ?? null,
    removeItem: (key: string): void => {
      items.delete(key);
    },
    setItem: (key: string, value: string): void => {
      items.set(key, value);
    },
  };
}

function throwStorageError(): never {
  throw new Error('SecurityError');
}

describe('SafeStorage', () => {
  test('writes, reads and removes items', () => {
    const memoryStorage = createMemoryStorage();
    const storage = new SafeStorage(() => memoryStorage);

    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), null);
    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), true);
    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), 'dark');
    assert.strictEqual(storage.removeItem(STORAGE_KEYS.THEME), true);
    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), null);
  });

  test('reads the storage lazily on every call', () => {
    const memoryStorage = createMemoryStorage();
    let isAvailable = false;
    const storage = new SafeStorage(() => (isAvailable ? memoryStorage : undefined));

    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), false);

    isAvailable = true;

    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), true);
    assert.strictEqual(memoryStorage.getItem(STORAGE_KEYS.THEME), 'dark');
  });

  test('falls back when the storage is missing', () => {
    const storage = new SafeStorage(() => undefined);

    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), null);
    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), false);
    assert.strictEqual(storage.removeItem(STORAGE_KEYS.THEME), false);
  });

  test('falls back when accessing the storage throws', () => {
    const storage = new SafeStorage(throwStorageError);

    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), null);
    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), false);
    assert.strictEqual(storage.removeItem(STORAGE_KEYS.THEME), false);
  });

  test('returns false when the quota is exceeded', () => {
    const quotaExceededStorage: Storage = {
      ...createMemoryStorage(),
      setItem: throwStorageError,
    };
    const storage = new SafeStorage(() => quotaExceededStorage);

    assert.strictEqual(storage.setItem(STORAGE_KEYS.THEME, 'dark'), false);
    assert.strictEqual(storage.getItem(STORAGE_KEYS.THEME), null);
  });

  test('writes and reads JSON values', () => {
    const memoryStorage = createMemoryStorage();
    const storage = new SafeStorage(() => memoryStorage);
    const sessionUser = { id: 'u1', roles: ['student'] };

    assert.strictEqual(storage.setJson(STORAGE_KEYS.SESSION_USER, sessionUser), true);
    assert.strictEqual(
      memoryStorage.getItem(STORAGE_KEYS.SESSION_USER),
      JSON.stringify(sessionUser),
    );
    assert.deepStrictEqual(storage.getJson(STORAGE_KEYS.SESSION_USER), sessionUser);
  });

  test('returns null for missing or malformed JSON', () => {
    const memoryStorage = createMemoryStorage();
    const storage = new SafeStorage(() => memoryStorage);

    assert.strictEqual(storage.getJson(STORAGE_KEYS.SESSION_USER), null);

    memoryStorage.setItem(STORAGE_KEYS.SESSION_USER, '{broken');

    assert.strictEqual(storage.getJson(STORAGE_KEYS.SESSION_USER), null);
  });

  test('returns false when a value cannot be serialized', () => {
    const storage = new SafeStorage(createMemoryStorage);

    assert.strictEqual(storage.setJson(STORAGE_KEYS.SESSION_USER, { id: 1n }), false);
  });
});
