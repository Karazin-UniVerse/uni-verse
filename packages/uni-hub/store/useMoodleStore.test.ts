import { describe, it, expect, vi, beforeEach } from 'vitest';
import { STORAGE_KEYS } from '@core/constants/storage';
import { LinkMoodleMode } from '@uni-hub/components/auth';
import { useMoodleStore } from './useMoodleStore';

vi.mock('@uni-hub/utils/browser', () => ({
  isBrowser: true,
}));

describe('useMoodleStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useMoodleStore.setState(useMoodleStore.getInitialState());
  });

  it('starts with empty assignment filters and closed modals', () => {
    const state = useMoodleStore.getState();

    expect(state.dateFrom).toBe('');
    expect(state.dateTo).toBe('');
    expect(state.sortOrder).toBe('asc');
    expect(state.hideCompleted).toBe(false);
    expect(state.isLinkModalOpen).toBe(false);
    expect(state.isUnlinkModalOpen).toBe(false);
    expect(state.linkModalMode).toBe(LinkMoodleMode.CONNECT);
  });

  it('updates the assignment filters', () => {
    const { setDateFrom, setDateTo, setSortOrder, setHideCompleted } = useMoodleStore.getState();

    setDateFrom('2026-09-01');
    setDateTo('2026-09-30');
    setSortOrder('desc');
    setHideCompleted(true);

    const state = useMoodleStore.getState();

    expect(state.dateFrom).toBe('2026-09-01');
    expect(state.dateTo).toBe('2026-09-30');
    expect(state.sortOrder).toBe('desc');
    expect(state.hideCompleted).toBe(true);
  });

  it('opens the link modal in the requested mode and closes it', () => {
    useMoodleStore.getState().openLinkModal(LinkMoodleMode.CHANGE);

    expect(useMoodleStore.getState().isLinkModalOpen).toBe(true);
    expect(useMoodleStore.getState().linkModalMode).toBe(LinkMoodleMode.CHANGE);

    useMoodleStore.getState().closeLinkModal();

    expect(useMoodleStore.getState().isLinkModalOpen).toBe(false);
  });

  it('opens the link modal in connect mode by default', () => {
    useMoodleStore.getState().openLinkModal();

    expect(useMoodleStore.getState().linkModalMode).toBe(LinkMoodleMode.CONNECT);
  });

  it('opens and closes the unlink modal', () => {
    useMoodleStore.getState().openUnlinkModal();

    expect(useMoodleStore.getState().isUnlinkModalOpen).toBe(true);

    useMoodleStore.getState().closeUnlinkModal();

    expect(useMoodleStore.getState().isUnlinkModalOpen).toBe(false);
  });

  it('marks Moodle as linked, closes the link modal and stores the flag', () => {
    useMoodleStore.setState({ isMoodleLinked: false, isLinkModalOpen: true });

    useMoodleStore.getState().completeLink();

    expect(useMoodleStore.getState().isMoodleLinked).toBe(true);
    expect(useMoodleStore.getState().isLinkModalOpen).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('true');
  });

  it('marks Moodle as unlinked, closes the unlink modal and stores the flag', () => {
    localStorage.setItem(STORAGE_KEYS.DASHBOARD_DATA, '{"courses":[]}');
    localStorage.setItem(STORAGE_KEYS.LAST_SYNC_TIME, '1000');
    useMoodleStore.setState({ isMoodleLinked: true, isUnlinkModalOpen: true });

    useMoodleStore.getState().completeUnlink();

    expect(useMoodleStore.getState().isMoodleLinked).toBe(false);
    expect(useMoodleStore.getState().isUnlinkModalOpen).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('false');
    expect(localStorage.getItem(STORAGE_KEYS.DASHBOARD_DATA)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.LAST_SYNC_TIME)).toBeNull();
  });

  it('reads the linked flag from storage and treats a missing flag as linked', () => {
    localStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'false');
    useMoodleStore.getState().syncLinkedFromStorage();

    expect(useMoodleStore.getState().isMoodleLinked).toBe(false);

    localStorage.removeItem(STORAGE_KEYS.IS_MOODLE_LINKED);
    useMoodleStore.getState().syncLinkedFromStorage();

    expect(useMoodleStore.getState().isMoodleLinked).toBe(true);
  });

  it('updates storage and state via setLinked', () => {
    useMoodleStore.getState().setLinked(false);

    expect(useMoodleStore.getState().isMoodleLinked).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('false');

    useMoodleStore.getState().setLinked(true);

    expect(useMoodleStore.getState().isMoodleLinked).toBe(true);
    expect(localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('true');
  });

  it('resets ephemeral filters and re-reads linked flag from storage in resetSession', () => {
    localStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'false');
    useMoodleStore.setState({
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      sortOrder: 'desc',
      hideCompleted: true,
      isMoodleLinked: true,
      isLinkModalOpen: true,
    });

    useMoodleStore.getState().resetSession();

    const state = useMoodleStore.getState();

    expect(state.dateFrom).toBe('');
    expect(state.dateTo).toBe('');
    expect(state.sortOrder).toBe('asc');
    expect(state.hideCompleted).toBe(false);
    expect(state.isLinkModalOpen).toBe(false);
    expect(state.isMoodleLinked).toBe(false);
  });
});
