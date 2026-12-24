import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeLocalStorage } from '@core/utils/storage';
import { useGamificationStore } from '@uni-hub/store/useGamificationStore';
import { useAuthProtection } from './useAuthProtection';
import { STORAGE_KEYS } from '@core/constants/storage';

const replace = vi.fn();
const router = { replace };
const clearQueryCache = vi.fn();
const queryClient = { clear: clearQueryCache };

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => queryClient }));

let loggedIn = true;

vi.mock('@core/utils/auth', () => ({ isLoggedIn: () => loggedIn }));

describe('useAuthProtection', () => {
  beforeEach(() => {
    loggedIn = true;
    localStorage.clear();
    replace.mockClear();
    clearQueryCache.mockClear();
    vi.spyOn(safeLocalStorage, 'getItem').mockImplementation((key) =>
      key === STORAGE_KEYS.SESSION_USER
        ? JSON.stringify({ id: 'alice', email: 'alice@karazin.ua', roles: [], isLinked: false })
        : localStorage.getItem(key),
    );
    useGamificationStore.setState(useGamificationStore.getInitialState());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not redirect when user is authenticated with matching session user', () => {
    renderHook(() => useAuthProtection('alice'));

    expect(replace).not.toHaveBeenCalled();
    expect(clearQueryCache).not.toHaveBeenCalled();
  });

  it('redirects to /login and clears active user when user is not logged in', () => {
    loggedIn = false;
    useGamificationStore.getState().setActiveUser('alice');

    renderHook(() => useAuthProtection('alice'));

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
  });

  it('redirects to /login and clears active user and stale session storage when sessionUser is missing', () => {
    localStorage.setItem(STORAGE_KEYS.IS_LOGGED_IN, 'true');
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'legacy-jwt');
    vi.mocked(safeLocalStorage.getItem).mockImplementation((key) =>
      key === STORAGE_KEYS.SESSION_USER ? null : localStorage.getItem(key),
    );
    useGamificationStore.getState().setActiveUser('alice');

    renderHook(() => useAuthProtection('alice'));

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBeNull();
  });

  it('redirects to /login and clears active user when userId is null', () => {
    renderHook(() => useAuthProtection(null));

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
  });

  it('redirects to /login and clears active user when sessionUser id mismatches userId', () => {
    vi.mocked(safeLocalStorage.getItem).mockReturnValue(
      JSON.stringify({ id: 'bob', email: 'bob@karazin.ua', roles: [], isLinked: false }),
    );
    useGamificationStore.getState().setActiveUser('alice');

    renderHook(() => useAuthProtection('alice'));

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
  });

  it('redirects to /login on cross-tab storage change when session owner changes', () => {
    renderHook(() => useAuthProtection('alice'));

    vi.mocked(safeLocalStorage.getItem).mockReturnValue(
      JSON.stringify({ id: 'bob', email: 'bob@karazin.ua', roles: [], isLinked: false }),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.SESSION_USER }));
    });

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
  });

  it('redirects to /login on cross-tab storage change when session ends', () => {
    renderHook(() => useAuthProtection('alice'));

    loggedIn = false;
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.SESSION_USER }));
    });

    expect(replace).toHaveBeenCalledWith('/login');
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useGamificationStore.getState().activeUserId).toBeNull();
  });

  it('cleans up storage listener on unmount', () => {
    const { unmount } = renderHook(() => useAuthProtection('alice'));

    unmount();
    loggedIn = false;
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.SESSION_USER }));
    });

    expect(replace).not.toHaveBeenCalled();
  });
});
