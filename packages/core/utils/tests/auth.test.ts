import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { isLoggedIn } from '../auth.ts';
import { STORAGE_KEYS } from '../../constants/storage.ts';

describe('auth utilities', () => {
  test('isLoggedIn returns false when storage is empty or missing credentials', () => {
    assert.strictEqual(isLoggedIn(), false);

    const emptyStore = { getItem: () => null };

    assert.strictEqual(isLoggedIn(emptyStore), false);
  });

  test('isLoggedIn checks session correctly', () => {
    const validStore = {
      getItem: (key: string) => (key === STORAGE_KEYS.IS_LOGGED_IN ? 'true' : null),
    };

    assert.strictEqual(isLoggedIn(validStore), true);

    const invalidStore = {
      getItem: (key: string) => (key === STORAGE_KEYS.IS_LOGGED_IN ? 'false' : null),
    };

    assert.strictEqual(isLoggedIn(invalidStore), false);
  });
});
