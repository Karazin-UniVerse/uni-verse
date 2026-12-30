import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@core/constants/storage';
import { useGamificationStore } from './useGamificationStore';

describe('account-scoped daily streak', () => {
  beforeEach(() => {
    localStorage.clear();
    useGamificationStore.setState(useGamificationStore.getInitialState());
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 20, 12));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('counts local calendar days once and resets after a missed day', () => {
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    store.checkIn();
    store.checkIn();
    expect(useGamificationStore.getState().currentStreak).toBe(1);
    vi.setSystemTime(new Date(2026, 9, 21, 12));
    store.checkIn();
    expect(useGamificationStore.getState().currentStreak).toBe(2);
    vi.setSystemTime(new Date(2026, 9, 23, 12));
    store.checkIn();
    expect(useGamificationStore.getState().currentStreak).toBe(1);
  });

  it('isolates streaks and badges and restores each account after logout', () => {
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    store.checkIn();
    store.unlockBadge('NIGHT_OWL');
    store.setSoundEnabled(false);
    vi.setSystemTime(new Date(2026, 9, 21, 12));
    store.checkIn();
    store.setActiveUser(null);
    expect(useGamificationStore.getState().currentStreak).toBe(0);
    expect(store.unlockBadge('SEMESTER_MASTER')).toBe(false);
    store.checkIn();
    store.setActiveUser('bob');
    expect(useGamificationStore.getState().currentStreak).toBe(0);
    expect(useGamificationStore.getState().unlockedBadges).toEqual([]);
    expect(useGamificationStore.getState().soundEnabled).toBe(false);
    store.checkIn();
    store.setActiveUser('alice');
    expect(useGamificationStore.getState().currentStreak).toBe(2);
    expect(useGamificationStore.getState().unlockedBadges).toEqual(['NIGHT_OWL']);
    expect(store.unlockBadge('NIGHT_OWL')).toBe(false);
  });

  it('persists account progress without persisting the active session', async () => {
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    store.checkIn();
    store.unlockBadge('NIGHT_OWL');
    const saved = localStorage.getItem(STORAGE_KEYS.GAMIFICATION);

    expect(saved).not.toBeNull();
    useGamificationStore.setState(useGamificationStore.getInitialState());
    localStorage.setItem(STORAGE_KEYS.GAMIFICATION, saved!);
    await useGamificationStore.persist.rehydrate();
    expect(useGamificationStore.getState().activeUserId).toBeNull();
    store.setActiveUser('alice');
    expect(useGamificationStore.getState().currentStreak).toBe(1);
    expect(useGamificationStore.getState().unlockedBadges).toEqual(['NIGHT_OWL']);
  });

  it('discards unowned legacy progress but preserves sound preferences', async () => {
    localStorage.setItem(
      STORAGE_KEYS.GAMIFICATION,
      JSON.stringify({
        version: 0,
        state: {
          currentStreak: 99,
          lastActiveDate: '2026-10-19',
          unlockedBadges: ['NIGHT_OWL'],
          soundEnabled: false,
        },
      }),
    );
    await useGamificationStore.persist.rehydrate();
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    store.checkIn();
    expect(useGamificationStore.getState().currentStreak).toBe(1);
    expect(useGamificationStore.getState().unlockedBadges).toEqual([]);
    expect(useGamificationStore.getState().soundEnabled).toBe(false);
  });

  it('preserves progress written by another tab when changing sound or ending a session', () => {
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    store.checkIn();
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.GAMIFICATION)!);

    saved.state.progressByUser.bob = {
      currentStreak: 8,
      lastActiveDate: '2026-10-20',
      unlockedBadges: ['NIGHT_OWL'],
      lastCheckInWasNight: false,
    };
    saved.state.progressByUser.alice.unlockedBadges = ['SEMESTER_MASTER'];
    localStorage.setItem(STORAGE_KEYS.GAMIFICATION, JSON.stringify(saved));
    store.setSoundEnabled(false);
    store.setActiveUser(null);
    expect(
      JSON.parse(localStorage.getItem(STORAGE_KEYS.GAMIFICATION)!).state.progressByUser.bob
        .currentStreak,
    ).toBe(8);
    store.setActiveUser('alice');
    expect(useGamificationStore.getState().unlockedBadges).toContain('SEMESTER_MASTER');
  });

  it.each([
    [new Date(2026, 0, 1, 12), '2025-12-31'],
    [new Date(2024, 2, 1, 12), '2024-02-29'],
    [new Date(2026, 2, 1, 12), '2026-02-28'],
  ])('increments across a calendar boundary %s', (today, yesterday) => {
    const store = useGamificationStore.getState();

    store.setActiveUser('alice');
    useGamificationStore.setState({
      progressByUser: {
        alice: {
          currentStreak: 4,
          lastActiveDate: yesterday,
          unlockedBadges: [],
          lastCheckInWasNight: false,
        },
      },
    });
    vi.setSystemTime(today);
    store.checkIn();
    expect(useGamificationStore.getState().currentStreak).toBe(5);
  });

  it('keeps the progress in memory when the storage is blocked', async () => {
    vi.resetModules();
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access is denied', 'SecurityError');
    });

    const { useGamificationStore: blockedStore } = await import('./useGamificationStore');

    blockedStore.getState().setActiveUser('alice');
    blockedStore.getState().checkIn();
    blockedStore.getState().unlockBadge('NIGHT_OWL');
    blockedStore.getState().unlockBadge('SEMESTER_MASTER');

    expect(blockedStore.getState().currentStreak).toBe(1);
    expect(blockedStore.getState().unlockedBadges).toEqual(['NIGHT_OWL', 'SEMESTER_MASTER']);
  });

  it('keeps unsaved progress and still ends the session when a storage write fails', async () => {
    const savedProgress = JSON.stringify({
      version: 1,
      state: {
        progressByUser: {
          alice: {
            currentStreak: 4,
            lastActiveDate: '2026-10-19',
            unlockedBadges: [],
            lastCheckInWasNight: false,
          },
        },
        soundEnabled: true,
      },
    });

    vi.resetModules();
    vi.stubGlobal('localStorage', {
      getItem: () => savedProgress,
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
      removeItem: () => {},
    });

    const { useGamificationStore: fullStore } = await import('./useGamificationStore');

    fullStore.getState().setActiveUser('alice');
    fullStore.getState().checkIn();
    fullStore.getState().unlockBadge('NIGHT_OWL');
    fullStore.getState().unlockBadge('SEMESTER_MASTER');
    expect(fullStore.getState().currentStreak).toBe(5);
    expect(fullStore.getState().unlockedBadges).toEqual(['NIGHT_OWL', 'SEMESTER_MASTER']);
    fullStore.getState().setActiveUser(null);
    expect(fullStore.getState().activeUserId).toBeNull();
  });

  it('should retain loaded progress when rehydration has no persisted progress map', async () => {
    useGamificationStore.setState({
      activeUserId: null,
      progressByUser: {
        alice: {
          currentStreak: 4,
          lastActiveDate: '2026-10-19',
          unlockedBadges: ['NIGHT_OWL'],
          lastCheckInWasNight: false,
        },
      },
    });
    localStorage.setItem(
      STORAGE_KEYS.GAMIFICATION,
      JSON.stringify({
        version: 1,
        state: {
          soundEnabled: false,
        },
      }),
    );

    await useGamificationStore.persist.rehydrate();

    expect(useGamificationStore.getState().progressByUser.alice).toEqual({
      currentStreak: 4,
      lastActiveDate: '2026-10-19',
      unlockedBadges: ['NIGHT_OWL'],
      lastCheckInWasNight: false,
    });
  });

  it('keeps unsaved progress when persisted JSON has a malformed state', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ version: 1, state: null }),
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
      removeItem: () => {},
    });

    const { useGamificationStore: malformedStore } = await import('./useGamificationStore');

    malformedStore.getState().setActiveUser('alice');
    malformedStore.getState().checkIn();

    expect(malformedStore.getState().progressByUser.alice).toEqual({
      currentStreak: 1,
      lastActiveDate: '2026-10-20',
      unlockedBadges: [],
      lastCheckInWasNight: false,
    });
  });

  it('should preserve another tab progress when a pending snapshot replaces a later disk snapshot', async () => {
    let stored = JSON.stringify({
      version: 1,
      state: {
        progressByUser: {},
        soundEnabled: true,
      },
    });
    let writeFails = false;

    vi.resetModules();
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        if (writeFails) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }

        stored = value;
      },
      removeItem: () => {
        stored = '';
      },
    });

    const { useGamificationStore: pendingStore } = await import('./useGamificationStore');

    pendingStore.getState().setActiveUser('alice');
    pendingStore.getState().checkIn();
    writeFails = true;
    pendingStore.getState().unlockBadge('NIGHT_OWL');

    const diskSnapshot = JSON.parse(stored);

    diskSnapshot.state.progressByUser.bob = {
      currentStreak: 8,
      lastActiveDate: '2026-10-20',
      unlockedBadges: ['NIGHT_OWL'],
      lastCheckInWasNight: false,
    };
    stored = JSON.stringify(diskSnapshot);
    writeFails = false;
    pendingStore.getState().setSoundEnabled(false);

    expect(JSON.parse(stored).state.progressByUser.bob.currentStreak).toBe(8);
  });
});
