import { create } from 'zustand';
import { LinkMoodleMode } from '@uni-hub/components/auth';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';
import { isBrowser } from '@uni-hub/utils/browser';

type SortOrder = 'asc' | 'desc';

type MoodleState = {
  dateFrom: string;
  dateTo: string;
  sortOrder: SortOrder;
  hideCompleted: boolean;
  isMoodleLinked: boolean;
  linkModalMode: LinkMoodleMode;
  isLinkModalOpen: boolean;
  isUnlinkModalOpen: boolean;
  setDateFrom: (dateFrom: string) => void;
  setDateTo: (dateTo: string) => void;
  setSortOrder: (sortOrder: SortOrder) => void;
  setHideCompleted: (hideCompleted: boolean) => void;
  setLinked: (isLinked: boolean) => void;
  syncLinkedFromStorage: () => void;
  resetSession: () => void;
  openLinkModal: (mode?: LinkMoodleMode) => void;
  closeLinkModal: () => void;
  openUnlinkModal: () => void;
  closeUnlinkModal: () => void;
  completeLink: () => void;
  completeUnlink: () => void;
};

export const readLinkedFlag = (): boolean =>
  !isBrowser || safeLocalStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED) !== 'false';

export const useMoodleStore = create<MoodleState>()((set) => ({
  dateFrom: '',
  dateTo: '',
  sortOrder: 'asc',
  hideCompleted: false,
  isMoodleLinked: readLinkedFlag(),
  linkModalMode: LinkMoodleMode.CONNECT,
  isLinkModalOpen: false,
  isUnlinkModalOpen: false,

  setDateFrom: (dateFrom) => set({ dateFrom }),
  setDateTo: (dateTo) => set({ dateTo }),
  setSortOrder: (sortOrder) => set({ sortOrder }),
  setHideCompleted: (hideCompleted) => set({ hideCompleted }),

  setLinked: (isLinked) => {
    safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, isLinked ? 'true' : 'false');
    set({ isMoodleLinked: isLinked });
  },

  syncLinkedFromStorage: () => set({ isMoodleLinked: readLinkedFlag() }),

  resetSession: () =>
    set({
      dateFrom: '',
      dateTo: '',
      sortOrder: 'asc',
      hideCompleted: false,
      isMoodleLinked: readLinkedFlag(),
      linkModalMode: LinkMoodleMode.CONNECT,
      isLinkModalOpen: false,
      isUnlinkModalOpen: false,
    }),

  openLinkModal: (mode = LinkMoodleMode.CONNECT) =>
    set({ linkModalMode: mode, isLinkModalOpen: true }),
  closeLinkModal: () => set({ isLinkModalOpen: false }),
  openUnlinkModal: () => set({ isUnlinkModalOpen: true }),
  closeUnlinkModal: () => set({ isUnlinkModalOpen: false }),

  completeLink: () => {
    safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'true');
    set({ isLinkModalOpen: false, isMoodleLinked: true });
  },
  completeUnlink: () => {
    safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'false');
    safeLocalStorage.removeItem(STORAGE_KEYS.DASHBOARD_DATA);
    safeLocalStorage.removeItem(STORAGE_KEYS.LAST_SYNC_TIME);
    set({ isUnlinkModalOpen: false, isMoodleLinked: false });
  },
}));
