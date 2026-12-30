import assert from 'node:assert/strict';
import test, { afterEach, describe } from 'node:test';
import { STORAGE_KEYS } from '../../constants/storage.ts';
import { isLoggedIn } from '../auth.ts';

function stubLoggedInFlag(flag: string | null): void {
  globalThis.localStorage = {
    getItem: (key: string): string | null => (key === STORAGE_KEYS.IS_LOGGED_IN ? flag : null),
  } as Storage;
}

describe('auth utilities', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  test('isLoggedIn returns false when storage is unavailable or the flag is missing', () => {
    assert.strictEqual(isLoggedIn(), false);

    stubLoggedInFlag(null);

    assert.strictEqual(isLoggedIn(), false);
  });

  test('isLoggedIn checks session correctly', () => {
    stubLoggedInFlag('true');

    assert.strictEqual(isLoggedIn(), true);

    stubLoggedInFlag('false');

    assert.strictEqual(isLoggedIn(), false);
  });
});
