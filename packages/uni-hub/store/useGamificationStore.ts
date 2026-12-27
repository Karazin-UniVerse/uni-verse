import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';
import type { BadgeId } from '@uni-hub/constants/gamification';
import { shiftDateKey, toLocalDateKey } from '@uni-hub/utils/gamification';
import { fireConfetti } from '@uni-hub/utils/confetti';
import { playSuccess } from '@uni-hub/utils/soundEffects';

type UserProgress = {
  currentStreak: number;
  lastActiveDate: string | null;
  unlockedBadges: BadgeId[];
  lastCheckInWasNight: boolean;
};

const EMPTY_PROGRESS: UserProgress = {
  currentStreak: 0,
  lastActiveDate: null,
  unlockedBadges: [],
  lastCheckInWasNight: false,
};

type GamificationState = UserProgress & {
  activeUserId: string | null;
  progressByUser: Record<string, UserProgress>;
  soundEnabled: boolean;
  setActiveUser: (userId: string | null) => void;
  checkIn: () => void;
  unlockBadge: (id: BadgeId) => boolean;
  setSoundEnabled: (enabled: boolean) => void;
  triggerCelebration: () => void;
};

let unsavedState: string | null = null;

type PersistedGamificationState = {
  state?: {
    progressByUser?: Record<string, UserProgress>;
    soundEnabled?: boolean;
  };
};

function parsePersistedGamificationState(value: string | null): PersistedGamificationState | null {
  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value) as PersistedGamificationState;
  } catch {
    return null;
  }
}

function reconcileGamificationState(diskValue: string | null, pendingValue: string): string {
  const diskState = parsePersistedGamificationState(diskValue);
  const pendingState = parsePersistedGamificationState(pendingValue);

  if (!diskState || !pendingState) {
    return pendingValue;
  }

  const diskProgress = diskState.state?.progressByUser ?? {};
  const pendingProgress = pendingState.state?.progressByUser ?? {};

  return JSON.stringify({
    ...diskState,
    ...pendingState,
    state: {
      ...diskState.state,
      ...pendingState.state,
      progressByUser: {
        ...diskProgress,
        ...pendingProgress,
      },
    },
  });
}

/** Every action rehydrates first, so a state that could not be written is served from memory. */
const gamificationStorage: StateStorage = {
  getItem: () => {
    const diskValue = safeLocalStorage.getItem(STORAGE_KEYS.GAMIFICATION);

    if (!unsavedState) {
      return diskValue;
    }

    return reconcileGamificationState(diskValue, unsavedState);
  },
  setItem: (_name, value) => {
    const diskValue = safeLocalStorage.getItem(STORAGE_KEYS.GAMIFICATION);
    const reconciledValue = reconcileGamificationState(diskValue, value);

    unsavedState = safeLocalStorage.setItem(STORAGE_KEYS.GAMIFICATION, reconciledValue)
      ? null
      : reconciledValue;
  },
  removeItem: () => {
    unsavedState = null;
    safeLocalStorage.removeItem(STORAGE_KEYS.GAMIFICATION);
  },
};

export const useGamificationStore = create<GamificationState>()(
  persist(
    (set, get) => ({
      ...EMPTY_PROGRESS,
      activeUserId: null,
      progressByUser: {},
      soundEnabled: true,

      setActiveUser: (userId) => {
        void useGamificationStore.persist.rehydrate();

        if (get().activeUserId === userId) return;

        set({
          ...((userId && get().progressByUser[userId]) || EMPTY_PROGRESS),
          activeUserId: userId,
        });
      },

      checkIn: () => {
        void useGamificationStore.persist.rehydrate();
        const today = toLocalDateKey();
        const { lastActiveDate, currentStreak, activeUserId, unlockedBadges } = get();

        if (!activeUserId || lastActiveDate === today) {
          return;
        }

        const yesterday = shiftDateKey(today, -1);
        const nextStreak = lastActiveDate === yesterday ? currentStreak + 1 : 1;
        const hour = new Date().getHours();
        const atNight = hour >= 22 || hour < 5;

        const progress: UserProgress = {
          currentStreak: nextStreak,
          lastActiveDate: today,
          lastCheckInWasNight: atNight,
          unlockedBadges,
        };

        set({ ...progress, progressByUser: { ...get().progressByUser, [activeUserId]: progress } });
      },

      unlockBadge: (id) => {
        void useGamificationStore.persist.rehydrate();
        const { unlockedBadges, activeUserId, currentStreak, lastActiveDate, lastCheckInWasNight } =
          get();

        if (!activeUserId || unlockedBadges.includes(id)) {
          return false;
        }

        const progress: UserProgress = {
          currentStreak,
          lastActiveDate,
          lastCheckInWasNight,
          unlockedBadges: [...unlockedBadges, id],
        };

        set({ ...progress, progressByUser: { ...get().progressByUser, [activeUserId]: progress } });

        return true;
      },

      setSoundEnabled: (enabled) => {
        void useGamificationStore.persist.rehydrate();
        set({ soundEnabled: enabled });
      },

      triggerCelebration: () => {
        fireConfetti();
        playSuccess(get().soundEnabled);
      },
    }),
    {
      name: STORAGE_KEYS.GAMIFICATION,
      storage: createJSONStorage(() => gamificationStorage),
      version: 1,
      merge: (persisted, current) => {
        const saved = persisted as
          Pick<GamificationState, 'progressByUser' | 'soundEnabled'> | undefined;
        const progressByUser = saved?.progressByUser ?? current.progressByUser;

        return {
          ...current,
          progressByUser,
          soundEnabled: saved?.soundEnabled ?? current.soundEnabled,
          ...((current.activeUserId && progressByUser[current.activeUserId]) || EMPTY_PROGRESS),
        };
      },
      migrate: (persisted) => ({
        progressByUser: {},
        soundEnabled: (persisted as { soundEnabled?: boolean }).soundEnabled ?? true,
      }),
      partialize: (state) => ({
        progressByUser: state.progressByUser,
        soundEnabled: state.soundEnabled,
      }),
    },
  ),
);
