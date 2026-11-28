import type { QueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@core/types/auth';
import { safeStorage } from './api.storage';
import { useGamificationStore } from '@uni-hub/store/useGamificationStore';

export const USER_SESSION_STORAGE_KEYS = [
  'isLoggedIn',
  'sessionUser',
  'accessToken',
  'authProvider',
  'isMoodleLinked',
  'moodleToken',
  'username',
  'userEmail',
  'universe_student_profile',
  'universe_student_profile_v2',
  'universe_dashboard_data',
  'universe_last_sync_time',
] as const;

const SESSION_REVISION_KEY = 'sessionRevision';
const SESSION_REFRESH_REVISION_KEY = 'sessionRefreshRevision';
const TAB_REVISION_ID = crypto.getRandomValues(new Uint32Array(2)).join('-');
const OWN_REFRESH_PREFIX = `own:${TAB_REVISION_ID}:`;
let localGeneration = 0;
let refreshRevisionSeq = 0;

function advanceSessionGeneration(): void {
  localGeneration += 1;
  safeStorage.setItem(SESSION_REVISION_KEY, crypto.getRandomValues(new Uint32Array(4)).join('-'));
  safeStorage.removeItem(SESSION_REFRESH_REVISION_KEY);
}

function advanceOwnSessionRefreshRevision(): void {
  refreshRevisionSeq += 1;
  safeStorage.setItem(SESSION_REFRESH_REVISION_KEY, `${OWN_REFRESH_PREFIX}${refreshRevisionSeq}`);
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
  const boundaryRevision = safeStorage.getItem(SESSION_REVISION_KEY) ?? '';
  const refreshRevision = safeStorage.getItem(SESSION_REFRESH_REVISION_KEY) ?? '';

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

  const currentBoundaryRevision = safeStorage.getItem(SESSION_REVISION_KEY) ?? '';

  return currentBoundaryRevision !== capturedBoundaryRevision;
}

export function hasExternalSameSessionRefresh(generation: string): boolean {
  if (hasSessionBoundaryChanged(generation)) {
    return false;
  }

  const { capturedRefreshRevision } = parseSessionGeneration(generation);
  const currentRefreshRevision = safeStorage.getItem(SESSION_REFRESH_REVISION_KEY) ?? '';

  return (
    currentRefreshRevision !== capturedRefreshRevision &&
    !currentRefreshRevision.startsWith(OWN_REFRESH_PREFIX)
  );
}

export function hasSessionChanged(generation: string): boolean {
  return hasSessionBoundaryChanged(generation) || hasExternalSameSessionRefresh(generation);
}

export function assertSessionBoundary(generation: string, operation = 'request'): void {
  if (hasSessionBoundaryChanged(generation)) {
    throw new Error(`Session changed during ${operation}`);
  }
}

export function assertSessionGeneration(generation: string, operation = 'request'): void {
  if (hasSessionChanged(generation)) {
    throw new Error(`Session changed during ${operation}`);
  }
}

export function readSessionUser(): SessionUser | null {
  const raw = safeStorage.getItem('sessionUser');

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<SessionUser> | null;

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
  } catch {
    return null;
  }
}

export function getSessionUserSnapshot(): SessionUser | null {
  const raw = safeStorage.getItem('sessionUser');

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
    if (event.key === null || event.key === 'sessionUser') {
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

  safeStorage.setItem('sessionUser', serialized);

  if (user.email) {
    safeStorage.setItem('userEmail', user.email);
  }

  cachedSessionUserRaw = serialized;
  cachedSessionUser = readSessionUser();
  notifySessionUserListeners();
}

export function clearUserSessionStorage(): void {
  advanceSessionGeneration();
  useGamificationStore.getState().setActiveUser(null);

  for (const key of USER_SESSION_STORAGE_KEYS) {
    safeStorage.removeItem(key);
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
