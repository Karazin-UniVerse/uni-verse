import type { QueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@core/types/auth';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';
import { useGamificationStore } from '@uni-hub/store/useGamificationStore';

export const USER_SESSION_STORAGE_KEYS = [
  STORAGE_KEYS.IS_LOGGED_IN,
  STORAGE_KEYS.SESSION_USER,
  STORAGE_KEYS.ACCESS_TOKEN,
  STORAGE_KEYS.AUTH_PROVIDER,
  STORAGE_KEYS.IS_MOODLE_LINKED,
  STORAGE_KEYS.MOODLE_TOKEN,
  STORAGE_KEYS.USER_NAME,
  STORAGE_KEYS.USER_EMAIL,
  STORAGE_KEYS.LEGACY_STUDENT_PROFILE,
  STORAGE_KEYS.STUDENT_PROFILE,
  STORAGE_KEYS.DASHBOARD_DATA,
  STORAGE_KEYS.LAST_SYNC_TIME,
] as const;

const TAB_REVISION_ID = crypto.getRandomValues(new Uint32Array(2)).join('-');
const OWN_REFRESH_PREFIX = `own:${TAB_REVISION_ID}:`;
let localGeneration = 0;
let refreshRevisionSeq = 0;

function advanceSessionGeneration(): void {
  localGeneration += 1;
  safeLocalStorage.setItem(
    STORAGE_KEYS.SESSION_REVISION,
    crypto.getRandomValues(new Uint32Array(4)).join('-'),
  );
  safeLocalStorage.removeItem(STORAGE_KEYS.SESSION_REFRESH_REVISION);
}

function advanceOwnSessionRefreshRevision(): void {
  refreshRevisionSeq += 1;
  safeLocalStorage.setItem(
    STORAGE_KEYS.SESSION_REFRESH_REVISION,
    `${OWN_REFRESH_PREFIX}${refreshRevisionSeq}`,
  );
}

let cachedSessionUserRaw: string | null = null;
let cachedSessionUser: SessionUser | null = null;
const sessionUserListeners = new Set<() => void>();

function notifySessionUserListeners(): void {
  for (const listener of sessionUserListeners) {
    listener();
  }
}

export function getSessionGeneration(): string {
  const boundaryRevision = safeLocalStorage.getItem(STORAGE_KEYS.SESSION_REVISION) ?? '';
  const refreshRevision = safeLocalStorage.getItem(STORAGE_KEYS.SESSION_REFRESH_REVISION) ?? '';

  return `${localGeneration}|${boundaryRevision}|${refreshRevision}`;
}

function parseSessionGeneration(generation: string): {
  capturedLocalGeneration: string;
  capturedBoundaryRevision: string;
  capturedRefreshRevision: string;
} {
  const [
    capturedLocalGeneration = '',
    capturedBoundaryRevision = '',
    capturedRefreshRevision = '',
  ] = generation.split('|');

  return {
    capturedLocalGeneration,
    capturedBoundaryRevision,
    capturedRefreshRevision,
  };
}

export function hasSessionBoundaryChanged(generation: string): boolean {
  const { capturedLocalGeneration, capturedBoundaryRevision } = parseSessionGeneration(generation);

  if (capturedLocalGeneration !== String(localGeneration)) {
    return true;
  }

  const currentBoundaryRevision = safeLocalStorage.getItem(STORAGE_KEYS.SESSION_REVISION) ?? '';

  return currentBoundaryRevision !== capturedBoundaryRevision;
}

export function hasExternalSameSessionRefresh(generation: string): boolean {
  if (hasSessionBoundaryChanged(generation)) {
    return false;
  }

  const { capturedRefreshRevision } = parseSessionGeneration(generation);
  const currentRefreshRevision =
    safeLocalStorage.getItem(STORAGE_KEYS.SESSION_REFRESH_REVISION) ?? '';

  return (
    currentRefreshRevision !== capturedRefreshRevision &&
    !currentRefreshRevision.startsWith(OWN_REFRESH_PREFIX)
  );
}

export function assertSessionBoundary(generation: string, operation = 'request'): void {
  if (hasSessionBoundaryChanged(generation)) {
    throw new Error(`Session changed during ${operation}`);
  }
}

export function assertSessionGeneration(generation: string, operation = 'request'): void {
  if (hasSessionBoundaryChanged(generation) || hasExternalSameSessionRefresh(generation)) {
    throw new Error(`Session changed during ${operation}`);
  }
}

export function readSessionUser(): SessionUser | null {
  const parsed = safeLocalStorage.getJson(STORAGE_KEYS.SESSION_USER) as Partial<SessionUser> | null;

  if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') {
    return null;
  }

  return {
    id: parsed.id,
    email: typeof parsed.email === 'string' ? parsed.email : '',
    name: typeof parsed.name === 'string' ? parsed.name : null,
    roles: Array.isArray(parsed.roles) ? parsed.roles : [],
    isLinked: Boolean(parsed.isLinked),
  };
}

export function getSessionUserSnapshot(): SessionUser | null {
  const raw = safeLocalStorage.getItem(STORAGE_KEYS.SESSION_USER);

  if (raw === cachedSessionUserRaw) {
    return cachedSessionUser;
  }

  cachedSessionUserRaw = raw;
  cachedSessionUser = readSessionUser();

  return cachedSessionUser;
}

export function subscribeSessionUser(listener: () => void): () => void {
  sessionUserListeners.add(listener);

  const handleStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key === STORAGE_KEYS.SESSION_USER) {
      listener();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }

  return (): void => {
    sessionUserListeners.delete(listener);

    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

export function startSession(user: SessionUser): void {
  advanceSessionGeneration();
  safeLocalStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
  saveSessionUser(user);
}

export function saveSessionUser(user?: SessionUser | null): void {
  if (!user || typeof user.id !== 'string') {
    return;
  }

  const previousUser = readSessionUser();
  const serialized = JSON.stringify(user);

  if (previousUser && previousUser.id !== user.id) {
    advanceSessionGeneration();
  } else {
    advanceOwnSessionRefreshRevision();
  }

  safeLocalStorage.setItem(STORAGE_KEYS.SESSION_USER, serialized);

  if (user.email) {
    safeLocalStorage.setItem(STORAGE_KEYS.USER_EMAIL, user.email);
  }

  cachedSessionUserRaw = serialized;
  cachedSessionUser = readSessionUser();
  notifySessionUserListeners();
}

export function clearDashboardCache(): void {
  safeLocalStorage.removeItem(STORAGE_KEYS.DASHBOARD_DATA);
  safeLocalStorage.removeItem(STORAGE_KEYS.LAST_SYNC_TIME);
}

export function clearUserSessionStorage(): void {
  advanceSessionGeneration();
  useGamificationStore.getState().setActiveUser(null);

  for (const key of USER_SESSION_STORAGE_KEYS) {
    safeLocalStorage.removeItem(key);
  }

  cachedSessionUserRaw = null;
  cachedSessionUser = null;
  notifySessionUserListeners();
}

export function endSession(queryClient: QueryClient): void {
  void queryClient.cancelQueries();
  clearUserSessionStorage();
  queryClient.clear();
}
