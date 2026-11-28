import { RESPONSE_CODES } from '@core/constants/response-codes';
import { AUTH_ROUTES } from '@core/constants/routes';
import type { AuthResponse } from '@core/types/auth';
import { safeStorage, API_BASE_URL } from './api.storage';
import {
  assertSessionBoundary,
  assertSessionGeneration,
  clearUserSessionStorage,
  getSessionGeneration,
  hasExternalSameSessionRefresh,
  hasSessionBoundaryChanged,
  readSessionUser,
  saveSessionUser,
} from './api.session';

const AUTH_REFRESH_LOCK_NAME = 'universe:auth-refresh';

const CREDENTIAL_AND_LOGOUT_ENDPOINTS = [
  `/auth/${AUTH_ROUTES.LOGIN}`,
  `/auth/${AUTH_ROUTES.REGISTER}`,
  `/auth/${AUTH_ROUTES.GOOGLE}`,
  `/auth/${AUTH_ROUTES.LOGOUT}`,
] as const;

function matchesEndpointPrefix(endpoint: string, prefix: string): boolean {
  return (
    endpoint === prefix || endpoint.startsWith(`${prefix}?`) || endpoint.startsWith(`${prefix}/`)
  );
}

function isCredentialOrLogoutEndpoint(endpoint: string): boolean {
  return CREDENTIAL_AND_LOGOUT_ENDPOINTS.some((prefix) => matchesEndpointPrefix(endpoint, prefix));
}

const DEFAULT_REQUEST_TIMEOUT_MS = 10000;
const DOWNLOAD_REQUEST_TIMEOUT_MS = 20000;
const DEFAULT_RETRIES = 2;
const RETRY_DELAY_FACTOR_MS = 500;

/**
 * Builds a query string from a parameters dictionary, omitting undefined, null, or empty string fields.
 */
export function buildQueryString(params?: Record<string, unknown>): string {
  if (!params) {
    return '';
  }

  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      const formattedValue =
        typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : JSON.stringify(value);

      searchParams.append(key, formattedValue);
    }
  }

  const queryString = searchParams.toString();

  return queryString ? `?${queryString}` : '';
}

async function extractServerErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const errorJson = (await response.json()) as {
      message?: string | string[];
      error?: string;
    };

    if (Array.isArray(errorJson?.message)) {
      return errorJson.message.join(', ');
    }

    if (typeof errorJson?.message === 'string') {
      return errorJson.message;
    }

    if (typeof errorJson?.error === 'string') {
      return errorJson.error;
    }
  } catch {
    // response was not JSON
  }

  return undefined;
}

async function buildHttpErrorMessage(response: Response): Promise<string> {
  const serverMessage = await extractServerErrorMessage(response);

  return serverMessage
    ? `${serverMessage} (HTTP ${response.status})`
    : `HTTP error ${response.status}: ${response.statusText}`;
}

type ExecuteAttemptParams = {
  url: string;
  options: RequestInit;
  headers: Record<string, string>;
  signal: AbortSignal;
};

async function runWithAttemptTimeout<T>(
  timeoutMs: number,
  callerSignal: AbortSignal | null | undefined,
  run: (attemptSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () =>
      controller.abort(new DOMException(`Request timed out after ${timeoutMs}ms`, 'TimeoutError')),
    timeoutMs,
  );
  const onCallerAbort = (): void => controller.abort(callerSignal?.reason);

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  let onAbortRace: (() => void) | undefined;

  const abortPromise = new Promise<never>((_resolve, reject) => {
    const rejectAborted = (): void => {
      reject(
        controller.signal.reason ?? new DOMException('The operation was aborted', 'AbortError'),
      );
    };

    if (controller.signal.aborted) {
      rejectAborted();

      return;
    }

    onAbortRace = rejectAborted;
    controller.signal.addEventListener('abort', onAbortRace, { once: true });
  });

  try {
    return await Promise.race([run(controller.signal), abortPromise]);
  } finally {
    clearTimeout(timeoutId);

    if (onAbortRace) {
      controller.signal.removeEventListener('abort', onAbortRace);
    }

    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

async function withCrossTabRefreshLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;

  if (locks && typeof locks.request === 'function') {
    return locks.request(AUTH_REFRESH_LOCK_NAME, run);
  }

  return run();
}

async function executeAttempt({
  url,
  options,
  headers,
  signal,
}: ExecuteAttemptParams): Promise<Response> {
  return fetch(url, {
    ...options,
    headers,
    credentials: 'include',
    signal,
  });
}

let refreshPromise: Promise<void> | null = null;
let refreshEpoch = 0;

export function resetRefreshPromiseForTests(): void {
  refreshPromise = null;
  refreshEpoch = 0;
}

async function refreshAccessToken(): Promise<void> {
  if (refreshPromise) {
    return refreshPromise;
  }

  const startGeneration = getSessionGeneration();

  refreshPromise = (async () => {
    try {
      await withCrossTabRefreshLock(async () => {
        assertSessionBoundary(startGeneration, 'token refresh');

        if (hasExternalSameSessionRefresh(startGeneration)) {
          refreshEpoch += 1;

          return;
        }

        const data = await runWithAttemptTimeout(
          DEFAULT_REQUEST_TIMEOUT_MS,
          undefined,
          async (signal) => {
            const url = `${API_BASE_URL}/auth/${AUTH_ROUTES.REFRESH}`;
            const response = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
              },
              credentials: 'include',
              signal,
            });

            if (!response.ok) {
              const errorDetail = await buildHttpErrorMessage(response);

              if (signal.aborted) {
                throw signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
              }

              assertSessionGeneration(startGeneration, 'token refresh');

              if (
                response.status === RESPONSE_CODES.UNAUTHORIZED ||
                response.status === RESPONSE_CODES.FORBIDDEN
              ) {
                clearUserSessionStorage();
              }

              throw new Error(errorDetail);
            }

            return (await response.json()) as Partial<AuthResponse>;
          },
        );

        assertSessionGeneration(startGeneration, 'token refresh');

        if (!data.user) {
          clearUserSessionStorage();

          throw new Error(
            `Refresh response missing user session (HTTP ${RESPONSE_CODES.UNAUTHORIZED})`,
          );
        }

        saveSessionUser(data.user);
        refreshEpoch += 1;
      });
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

function isRefreshCandidate(endpoint: string, options: RequestOptions): boolean {
  if (options.skipAuthRefresh) {
    return false;
  }

  const isAuthEndpoint =
    matchesEndpointPrefix(endpoint, `/auth/${AUTH_ROUTES.REFRESH}`) ||
    isCredentialOrLogoutEndpoint(endpoint);

  if (isAuthEndpoint) {
    return false;
  }

  return safeStorage.getItem('isLoggedIn') === 'true' || Boolean(readSessionUser());
}

export type RequestOptions = RequestInit & {
  retries?: number;
  timeoutMs?: number;
  skipAuthRefresh?: boolean;
};

type ExecuteRequestParams<T> = {
  endpoint: string;
  url: string;
  options: RequestInit;
  headers: Record<string, string>;
  timeoutMs: number;
  requestOptions: RequestOptions;
  attemptGeneration: string;
  parseResponse?: (response: Response) => Promise<T>;
};

async function throwHttpError(
  response: Response,
  attemptGeneration: string,
  signal?: AbortSignal,
): Promise<never> {
  const errorDetail = await buildHttpErrorMessage(response);

  if (signal?.aborted) {
    throw signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
  }

  assertSessionGeneration(attemptGeneration);

  if (response.status === RESPONSE_CODES.UNAUTHORIZED) {
    clearUserSessionStorage();
  }

  throw new Error(errorDetail);
}

async function ensureFreshSessionForRetry(
  attemptEpoch: number,
  attemptGeneration: string,
): Promise<void> {
  assertSessionBoundary(attemptGeneration);

  if (attemptEpoch === refreshEpoch) {
    if (hasExternalSameSessionRefresh(attemptGeneration)) {
      refreshEpoch += 1;
    } else {
      await refreshAccessToken();
    }
  }

  assertSessionBoundary(attemptGeneration);
}

async function executeRequestWithRefresh<T>({
  endpoint,
  url,
  options,
  headers,
  timeoutMs,
  requestOptions,
  attemptGeneration,
  parseResponse,
}: ExecuteRequestParams<T>): Promise<{ data: T }> {
  const attemptEpoch = refreshEpoch;
  const parse =
    parseResponse ?? ((response: Response): Promise<T> => response.json() as Promise<T>);

  assertSessionBoundary(attemptGeneration);
  const initialOutcome = await runWithAttemptTimeout(timeoutMs, options.signal, async (signal) => {
    const initialResponse = await executeAttempt({ url, options, headers, signal });

    if (initialResponse.ok) {
      const data = await parse(initialResponse);

      return { kind: 'ok' as const, data };
    }

    if (
      initialResponse.status === RESPONSE_CODES.UNAUTHORIZED &&
      isRefreshCandidate(endpoint, requestOptions)
    ) {
      await initialResponse.body?.cancel().catch(() => undefined);

      return { kind: 'refresh' as const };
    }

    if (
      matchesEndpointPrefix(endpoint, `/auth/${AUTH_ROUTES.LOGOUT}`) &&
      initialResponse.status === RESPONSE_CODES.UNAUTHORIZED
    ) {
      await initialResponse.body?.cancel().catch(() => undefined);

      return { kind: 'ok' as const, data: undefined as T };
    }

    if (isCredentialOrLogoutEndpoint(endpoint)) {
      throw new Error(await buildHttpErrorMessage(initialResponse));
    }

    return throwHttpError(initialResponse, attemptGeneration, signal);
  });

  if (initialOutcome.kind === 'ok') {
    return { data: initialOutcome.data };
  }

  await ensureFreshSessionForRetry(attemptEpoch, attemptGeneration);

  const retryGeneration = getSessionGeneration();

  const retryData = await runWithAttemptTimeout(timeoutMs, options.signal, async (signal) => {
    const retryResponse = await executeAttempt({
      url,
      options,
      headers,
      signal,
    });

    if (!retryResponse.ok) {
      return throwHttpError(retryResponse, retryGeneration, signal);
    }

    return parse(retryResponse);
  });

  return { data: retryData };
}

async function executeRequest<T>(
  endpoint: string,
  requestOptions: RequestOptions = {},
  parseResponse?: (response: Response) => Promise<T>,
): Promise<{ data: T }> {
  const {
    retries = DEFAULT_RETRIES,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    ...options
  } = requestOptions;
  const url = `${API_BASE_URL}${endpoint}`;

  const buildAttemptHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string>),
  });

  const requestBoundaryGeneration = getSessionGeneration();

  const attemptRequest = async (currentAttempt: number): Promise<{ data: T }> => {
    const attemptGeneration = getSessionGeneration();

    try {
      const headers = buildAttemptHeaders();

      return await executeRequestWithRefresh<T>({
        endpoint,
        url,
        options,
        headers,
        timeoutMs,
        requestOptions,
        attemptGeneration,
        parseResponse,
      });
    } catch (error) {
      const isUnauthorized =
        error instanceof Error &&
        (error.message.includes(`HTTP error ${RESPONSE_CODES.UNAUTHORIZED}`) ||
          error.message.includes(`(HTTP ${RESPONSE_CODES.UNAUTHORIZED})`) ||
          error.message.includes(`HTTP error ${RESPONSE_CODES.FORBIDDEN}`) ||
          error.message.includes(`(HTTP ${RESPONSE_CODES.FORBIDDEN})`));
      const isSessionChanged =
        error instanceof Error && error.message.startsWith('Session changed during ');

      if (
        hasSessionBoundaryChanged(requestBoundaryGeneration) ||
        isSessionChanged ||
        isUnauthorized ||
        options.signal?.aborted ||
        currentAttempt >= retries
      ) {
        throw error;
      }

      const nextAttempt = currentAttempt + 1;
      const delay = nextAttempt * RETRY_DELAY_FACTOR_MS;

      await new Promise((resolve) => setTimeout(resolve, delay));

      return attemptRequest(nextAttempt);
    }
  };

  return attemptRequest(0);
}

export abstract class ApiClient {
  protected request<T>(
    endpoint: string,
    requestOptions: RequestOptions = {},
  ): Promise<{ data: T }> {
    return executeRequest<T>(endpoint, requestOptions);
  }

  protected async requestBlob(
    endpoint: string,
    requestOptions: RequestOptions = {},
  ): Promise<Blob> {
    const { data } = await executeRequest<Blob>(
      endpoint,
      { timeoutMs: DOWNLOAD_REQUEST_TIMEOUT_MS, ...requestOptions },
      (response) => response.blob(),
    );

    return data;
  }
}

const HTTP_STATUS_SUFFIX_PATTERN = /\(HTTP \d{3}\)$/;
const HTTP_TRANSPORT_ERROR_PATTERN = /^HTTP error \d{3}(?::|$)/i;

export function getErrorMessage(err: unknown, fallback: string): string {
  const resData = (err as { response?: { data?: { message?: string; error?: string } } })?.response
    ?.data;
  const rawMessage =
    err instanceof Error && err.message ? err.message : resData?.message || resData?.error;

  if (!rawMessage) {
    return fallback;
  }

  const trimmed = rawMessage.trim();

  if (HTTP_TRANSPORT_ERROR_PATTERN.test(trimmed)) {
    return fallback;
  }

  return trimmed.replace(HTTP_STATUS_SUFFIX_PATTERN, '').trim() || fallback;
}
