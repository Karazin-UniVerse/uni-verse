import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildQueryString, authApi, moodleApi, ApiClient, getErrorMessage } from './api';
import { resetRefreshPromiseForTests } from './api.request';
import { clearUserSessionStorage, saveSessionUser } from './api.session';
import { STORAGE_KEYS } from '@core/constants/storage';
import { countFailedAttempts, REQUEST_FAILURES } from '@uni-hub/utils/test-requests';

describe('UniHub API Service', () => {
  const originalFetch = global.fetch;
  const mockStorage: Record<string, string> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    resetRefreshPromiseForTests();

    for (const key of Object.keys(mockStorage)) {
      delete mockStorage[key];
    }

    // Mock global localStorage
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => mockStorage[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        mockStorage[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete mockStorage[key];
      }),
      clear: vi.fn(() => {
        for (const storageKey of Object.keys(mockStorage)) {
          delete mockStorage[storageKey];
        }
      }),
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  describe('buildQueryString', () => {
    it('should return empty string when params is undefined or null', () => {
      expect(buildQueryString()).toBe('');
      expect(buildQueryString(undefined)).toBe('');
    });

    it('should serialize basic key-value parameters', () => {
      const result = buildQueryString({ page: 1, limit: 20 });

      expect(result).toBe('?page=1&limit=20');
    });

    it('should ignore undefined, null, and empty string properties', () => {
      const result = buildQueryString({
        active: true,
        empty: '',
        nil: null,
        undef: undefined,
        search: 'algorithms',
      });

      expect(result).toBe('?active=true&search=algorithms');
    });

    it('should serialize object values safely using JSON.stringify without [object Object]', () => {
      const result = buildQueryString({
        filter: { status: 'completed' },
      });

      expect(result).toBe(`?filter=${encodeURIComponent('{"status":"completed"}')}`);
    });
  });

  describe('AuthApi', () => {
    const sampleSessionUser = {
      id: 'user-1',
      email: 'student@karazin.ua',
      name: 'Test Student',
      roles: ['MOODLE_STUDENT'],
      isLinked: true,
    };

    it('login should send POST to /auth/login and save non-secret session metadata without storing accessToken', async () => {
      const mockResponseData = {
        user: sampleSessionUser,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponseData,
      } as Response);

      const response = await authApi.login('student@karazin.ua', 'SecretPass123!');

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(response.data).toEqual(mockResponseData);
      expect(mockStorage.accessToken).toBeUndefined();
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(sampleSessionUser);
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(mockStorage.userEmail).toBe('student@karazin.ua');
    });

    it('logout should call /auth/logout and clear session metadata from localStorage', async () => {
      mockStorage.sessionUser = JSON.stringify(sampleSessionUser);
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ message: 'Logged out successfully' }),
      } as Response);

      await authApi.logout();

      expect(mockStorage.sessionUser).toBeUndefined();
      expect(mockStorage.accessToken).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
      expect(mockStorage.isMoodleLinked).toBeUndefined();
    });

    it('treats 401 from /auth/logout as a completed sign-out while preserving rejection on 500', async () => {
      mockStorage.sessionUser = JSON.stringify(sampleSessionUser);
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => ({ message: 'Server error' }),
      } as Response);

      await expect(authApi.logout()).rejects.toThrow('Server error (HTTP 500)');
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(mockStorage.sessionUser).toBeDefined();

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ message: 'Unauthorized' }),
      } as Response);

      await authApi.logout();
      expect(mockStorage.sessionUser).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('loginWithGoogle should send POST to /auth/google with idToken and store sessionUser', async () => {
      const mockGoogleResponse = {
        isLinked: true,
        user: sampleSessionUser,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGoogleResponse,
      } as Response);

      const response = await authApi.loginWithGoogle('mock-id-token-abc');

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(response.data).toEqual(mockGoogleResponse);
      expect(mockStorage.accessToken).toBeUndefined();
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(sampleSessionUser);
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(mockStorage.isMoodleLinked).toBe('true');

      const call = vi.mocked(global.fetch).mock.calls[0];

      expect(call[0]).toContain('/auth/google');
      expect(call[1]?.body).toBe(JSON.stringify({ idToken: 'mock-id-token-abc' }));
    });

    it('loginWithGoogle with isLinked: false should store sessionUser and mark isMoodleLinked as false', async () => {
      const unlinkedUser = { ...sampleSessionUser, isLinked: false };
      const mockGoogleResponse = {
        isLinked: false,
        user: unlinkedUser,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGoogleResponse,
      } as Response);

      const response = await authApi.loginWithGoogle('mock-id-token-unlinked');

      expect(response.data).toEqual(mockGoogleResponse);
      expect(mockStorage.accessToken).toBeUndefined();
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(unlinkedUser);
      expect(mockStorage.isLoggedIn).toBeUndefined();
      expect(mockStorage.isMoodleLinked).toBe('false');
    });

    it('loginWithGoogle should throw error with server message when domain is restricted (403)', async () => {
      const forbiddenMessage =
        'Доступ дозволено лише для облікових записів @student.karazin.ua та @karazin.ua';

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({
          statusCode: 403,
          message: forbiddenMessage,
          error: 'Forbidden',
        }),
      } as Response);

      await expect(authApi.loginWithGoogle('invalid-domain-token')).rejects.toThrow(
        forbiddenMessage,
      );
    });

    it('login, loginWithGoogle, linkMoodleAccount and logout do not retry failed requests', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('network down'));

      await expect(authApi.login('student@karazin.ua', 'SecretPass123!')).rejects.toThrow(
        'network down',
      );
      await expect(authApi.loginWithGoogle('google-id-token')).rejects.toThrow('network down');
      await expect(authApi.linkMoodleAccount('moodle-user', 'moodle-pass')).rejects.toThrow(
        'network down',
      );
      await expect(authApi.logout()).rejects.toThrow('network down');

      expect(global.fetch).toHaveBeenCalledTimes(4);
    });

    it.each(['linkMoodleAccount', 'unlinkMoodleAccount'] as const)(
      '%s discards responses belonging to a previous session',
      async (method) => {
        global.fetch = vi.fn().mockImplementation(async () => {
          mockStorage.sessionRevision = 'new-tab-revision';

          return { ok: true, json: async () => ({ user: sampleSessionUser, isLinked: true }) };
        });
        await expect(authApi[method]('student', 'password')).rejects.toThrow('Session changed');
        expect(mockStorage.sessionUser).toBeUndefined();
        expect(mockStorage.isMoodleLinked).toBeUndefined();
      },
    );

    it('linkMoodleAccount should send POST to /auth/moodle/link and store updated sessionUser', async () => {
      const mockLinkResponse = {
        isLinked: true,
        user: sampleSessionUser,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockLinkResponse,
      } as Response);

      const response = await authApi.linkMoodleAccount('moodle.student', 'SecretPassword');

      expect(response.data).toEqual(mockLinkResponse);
      expect(mockStorage.accessToken).toBeUndefined();
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(sampleSessionUser);
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(mockStorage.isMoodleLinked).toBe('true');

      const call = vi.mocked(global.fetch).mock.calls[0];

      expect(call[0]).toContain('/auth/moodle/link');
      expect(call[1]?.body).toBe(
        JSON.stringify({ username: 'moodle.student', password: 'SecretPassword' }),
      );
    });
  });

  describe('MoodleApi', () => {
    it('getCourses should request /moodle/courses', async () => {
      const mockCourses = [{ id: 101, fullname: 'Основи програмування' }];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockCourses,
      } as Response);

      const response = await moodleApi.getCourses();

      expect(response.data).toEqual(mockCourses);
      expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/moodle/courses');
    });

    it('getGrades should request /moodle/grades', async () => {
      const mockGrades = { grades: [{ courseId: 101, grade: '95' }] };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGrades,
      } as Response);

      const response = await moodleApi.getGrades();

      expect(response.data).toEqual(mockGrades);
      expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/moodle/grades');
    });

    it('getAssignments should serialize parameters into query string', async () => {
      const mockAssignments = [{ id: 1, name: 'Лабораторна 1' }];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockAssignments,
      } as Response);

      const res = await moodleApi.getAssignments({
        status: 'not_completed',
        sortByDate: 'asc',
      });

      expect(res.data).toEqual(mockAssignments);
      const calledUrl = (global.fetch as unknown as { mock: { calls: [string][] } }).mock
        .calls[0][0];

      expect(calledUrl).toContain('status=not_completed');
      expect(calledUrl).toContain('sortByDate=asc');
    });

    it('getEvents, getNotifications, and getStatistics should query endpoints', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      } as Response);

      await moodleApi.getEvents();
      await moodleApi.getNotifications();
      await moodleApi.getStatistics();

      const fetchMock = vi.mocked(global.fetch);

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[0][0]).toContain('/moodle/events');
      expect(fetchMock.mock.calls[1][0]).toContain('/moodle/notifications');
      expect(fetchMock.mock.calls[2][0]).toContain('/moodle/statistics');
    });

    it('getCourseContents and getAssignmentStatus should query parametrized routes', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({}),
      } as Response);

      await moodleApi.getCourseContents(205);
      await moodleApi.getAssignmentStatus(412);

      const fetchMock = vi.mocked(global.fetch);

      expect(fetchMock.mock.calls[0][0]).toContain('/moodle/courses/205/contents');
      expect(fetchMock.mock.calls[1][0]).toContain('/moodle/assignments/412/status');
    });

    it('submitAssignment and uploadFile should send POST with JSON payload', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      await moodleApi.submitAssignment(412, 'Done text', 10);
      await moodleApi.uploadFile('lab1.pdf', 'base64-data');

      const fetchMock = vi.mocked(global.fetch);

      expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');
      expect(fetchMock.mock.calls[0][1]?.body).toContain('Done text');

      expect(fetchMock.mock.calls[1][1]?.method).toBe('POST');
      expect(fetchMock.mock.calls[1][1]?.body).toContain('lab1.pdf');
    });

    describe.each(REQUEST_FAILURES)('after $failure', ({ respond }) => {
      it.each<[string, () => Promise<unknown>]>([
        ['submitAssignment', () => moodleApi.submitAssignment(412, 'Done text')],
        ['uploadFile', () => moodleApi.uploadFile('lab1.pdf', 'base64-data')],
      ])('should send %s once', async (_name, send) => {
        expect(await countFailedAttempts(send, respond)).toBe(1);
      });
    });

    it.each<[string, number, () => Promise<unknown>]>([
      ['submitAssignment', 20_000, () => moodleApi.submitAssignment(412, 'Done text')],
      ['uploadFile', 60_000, () => moodleApi.uploadFile('lab1.pdf', 'base64-data')],
    ])('should give up on %s only after %i ms', async (_name, timeoutMs, send) => {
      vi.useFakeTimers();
      global.fetch = vi.fn(() => new Promise<Response>(() => undefined));

      try {
        const onSettled = vi.fn();
        const rejection = expect(send().finally(onSettled)).rejects.toThrow(
          `Request timed out after ${timeoutMs}ms`,
        );

        await vi.advanceTimersByTimeAsync(timeoutMs - 1);
        expect(onSettled).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        await rejection;
      } finally {
        vi.useRealTimers();
      }
    });

    it('retries a failed request twice by default', async () => {
      vi.useFakeTimers();
      global.fetch = vi.fn().mockRejectedValue(new Error('network down'));

      try {
        const rejection = expect(moodleApi.getCourses()).rejects.toThrow('network down');

        await vi.runAllTimersAsync();
        await rejection;

        expect(global.fetch).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('should throw error when server returns HTTP error status', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      } as Response);

      await expect(moodleApi.getCourses()).rejects.toThrow('HTTP error 500');
    });
  });

  describe('Token Refresh and Session Handling', () => {
    const refreshedSessionUser = {
      id: 'user-1',
      email: 'student@karazin.ua',
      name: 'Test Student',
      roles: ['MOODLE_STUDENT'],
      isLinked: true,
    };

    it('automatically refreshes cookie session on 401 and retries original request', async () => {
      mockStorage.isLoggedIn = 'true';

      const mockCourses = [{ id: 101, fullname: 'Основи програмування' }];
      let cookieRefreshed = false;

      global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        expect(init?.credentials).toBe('include');
        expect((init?.headers as Record<string, string>)?.['X-Requested-With']).toBe(
          'XMLHttpRequest',
        );

        if (url.includes('/auth/refresh')) {
          cookieRefreshed = true;

          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ user: refreshedSessionUser }),
          } as Response);
        }

        if (url.includes('/moodle/courses')) {
          if (cookieRefreshed) {
            return Promise.resolve({
              ok: true,
              status: 200,
              json: async () => mockCourses,
            } as Response);
          }

          return Promise.resolve({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
          } as Response);
        }

        return Promise.reject(new Error(`Unexpected call to ${url}`));
      });

      const response = await moodleApi.getCourses();

      expect(response.data).toEqual(mockCourses);
      expect(mockStorage.accessToken).toBeUndefined();
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(refreshedSessionUser);

      const fetchCalls = vi.mocked(global.fetch).mock.calls;

      expect(fetchCalls).toHaveLength(3);
      expect(fetchCalls[0][0]).toContain('/moodle/courses');
      expect(fetchCalls[1][0]).toContain('/auth/refresh');
      expect(fetchCalls[2][0]).toContain('/moodle/courses');
    });

    it('should send a write again after a 401 and a session refresh', async () => {
      mockStorage.isLoggedIn = 'true';

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ user: refreshedSessionUser }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true }),
        } as Response);

      global.fetch = fetchMock;

      await expect(moodleApi.submitAssignment(412, 'Done text')).resolves.toEqual({
        data: { success: true },
      });

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[0][0]).toContain('/moodle/assignments/412/submission');
      expect(fetchMock.mock.calls[1][0]).toContain('/auth/refresh');
      expect(fetchMock.mock.calls[2][0]).toBe(fetchMock.mock.calls[0][0]);
      expect(fetchMock.mock.calls[2][1]?.method).toBe('POST');
      expect(fetchMock.mock.calls[2][1]?.body).toBe(fetchMock.mock.calls[0][1]?.body);
    });

    it('deduplicates concurrent 401 requests to a single /auth/refresh call', async () => {
      mockStorage.isLoggedIn = 'true';

      let refreshCallCount = 0;
      let cookieRefreshed = false;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          refreshCallCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 20));
          cookieRefreshed = true;

          return {
            ok: true,
            status: 200,
            json: async () => ({ user: refreshedSessionUser }),
          } as Response;
        }

        if (cookieRefreshed) {
          return {
            ok: true,
            status: 200,
            json: async () => [],
          } as Response;
        }

        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response;
      });

      const [coursesRes, gradesRes] = await Promise.all([
        moodleApi.getCourses(),
        moodleApi.getGrades(),
      ]);

      expect(coursesRes.data).toEqual([]);
      expect(gradesRes.data).toEqual([]);
      expect(refreshCallCount).toBe(1);
    });

    it('clears session storage and throws 401 when /auth/refresh returns 401', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/auth/refresh')) {
          return Promise.resolve({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: async () => ({ statusCode: 401, message: 'Refresh token expired' }),
          } as Response);
        }

        return Promise.resolve({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response);
      });

      await expect(moodleApi.getCourses()).rejects.toThrow('Refresh token expired (HTTP 401)');
      expect(mockStorage.sessionUser).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('clears session storage and throws 403 when /auth/refresh returns 403 Forbidden', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/auth/refresh')) {
          return Promise.resolve({
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            json: async () => ({ statusCode: 403, message: 'Refresh token revoked' }),
          } as Response);
        }

        return Promise.resolve({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response);
      });

      await expect(moodleApi.getCourses()).rejects.toThrow('Refresh token revoked (HTTP 403)');
      expect(mockStorage.sessionUser).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('reuses refreshed cookie session when a trailing 401 request completes after refresh', async () => {
      mockStorage.isLoggedIn = 'true';

      let refreshCallCount = 0;
      let gradesCallCount = 0;
      let releaseTrailingGrades401!: () => void;
      const trailingGrades401Gate = new Promise<void>((resolve) => {
        releaseTrailingGrades401 = resolve;
      });
      let cookieRefreshed = false;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          refreshCallCount += 1;
          cookieRefreshed = true;

          return {
            ok: true,
            status: 200,
            json: async () => ({ user: refreshedSessionUser }),
          } as Response;
        }

        if (url.includes('/moodle/grades')) {
          gradesCallCount += 1;

          if (gradesCallCount === 1) {
            await trailingGrades401Gate;

            return {
              ok: false,
              status: 401,
              statusText: 'Unauthorized',
              json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
            } as Response;
          }

          return {
            ok: true,
            status: 200,
            json: async () => [],
          } as Response;
        }

        if (cookieRefreshed) {
          return {
            ok: true,
            status: 200,
            json: async () => [],
          } as Response;
        }

        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response;
      });

      // Start both requests before refresh completes so trailing request enters with stale epoch
      const coursesPromise = moodleApi.getCourses();
      const trailingGradesPromise = moodleApi.getGrades();

      await coursesPromise;
      expect(refreshCallCount).toBe(1);

      // Now let the trailing request receive its initial 401 after refresh already bumped refreshEpoch
      releaseTrailingGrades401();

      const trailingResult = await trailingGradesPromise;

      expect(trailingResult.data).toEqual([]);
      expect(gradesCallCount).toBe(2);
      expect(refreshCallCount).toBe(1);
    });

    it('does not repopulate session or replay request if user logs out while refresh is in flight', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);

      let coursesCallCount = 0;
      let releaseRefresh!: () => void;
      const refreshGate = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      let refreshStarted!: () => void;
      const refreshStartedPromise = new Promise<void>((resolve) => {
        refreshStarted = resolve;
      });

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          refreshStarted();
          await refreshGate;

          return {
            ok: true,
            status: 200,
            json: async () => ({ user: refreshedSessionUser }),
          } as Response;
        }

        coursesCallCount += 1;

        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response;
      });

      const coursesPromise = moodleApi.getCourses();

      await refreshStartedPromise;
      clearUserSessionStorage();
      releaseRefresh();

      await expect(coursesPromise).rejects.toThrow('Session changed during token refresh');
      expect(mockStorage.sessionUser).toBeUndefined();
      expect(coursesCallCount).toBe(1);
    });

    it('preserves a replacement session when an in-flight refresh is rejected', async () => {
      mockStorage.isLoggedIn = 'true';
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mockStorage.sessionRevision = 'another-tab-login';
          mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);
        }

        return { ok: false, status: 401, json: async () => ({ message: 'Unauthorized' }) };
      });

      await expect(moodleApi.getCourses()).rejects.toThrow(
        /^Session changed during token refresh$/,
      );
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(refreshedSessionUser);
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('preserves session state saved by another tab when a competing 403 refresh is rejected', async () => {
      const winnerUser = { ...refreshedSessionUser, name: 'Tab A Refreshed' };

      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mockStorage.sessionRefreshRevision = 'own:other-tab:1';
          mockStorage.sessionUser = JSON.stringify(winnerUser);

          return {
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            json: async () => ({ statusCode: 403, message: 'Access Denied' }),
          } as Response;
        }

        return { ok: false, status: 401, json: async () => ({ message: 'Unauthorized' }) };
      });

      await expect(moodleApi.getCourses()).rejects.toThrow(
        /^Session changed during token refresh$/,
      );
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(winnerUser);
    });

    it('keeps a superseded refresh rejection from wiping a newer session even after local metadata saves', async () => {
      const winnerUser = { ...refreshedSessionUser, name: 'Tab B Signed In' };

      saveSessionUser(refreshedSessionUser);
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mockStorage.sessionRevision = 'tab-b-new-session-boundary';
          saveSessionUser(winnerUser);

          return {
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
          } as Response;
        }

        return { ok: false, status: 401, json: async () => ({ message: 'Unauthorized' }) };
      });

      await expect(moodleApi.getCourses()).rejects.toThrow(
        /^Session changed during token refresh$/,
      );
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(winnerUser);
    });

    it('reuses a cross-tab refresh completed while waiting on navigator.locks without issuing a duplicate /auth/refresh', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);
      let coursesCallCount = 0;

      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');

      Object.defineProperty(globalThis.navigator, 'locks', {
        configurable: true,
        value: {
          request: vi.fn(async (_name: string, callback: () => Promise<unknown>) => {
            mockStorage.sessionRefreshRevision = 'own:other-tab-winner:1';

            return callback();
          }),
        },
      });

      try {
        global.fetch = vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/auth/refresh')) {
            throw new Error('Unexpected duplicate refresh call');
          }

          coursesCallCount += 1;

          if (coursesCallCount === 1) {
            return {
              ok: false,
              status: 401,
              statusText: 'Unauthorized',
              json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
            } as Response;
          }

          return {
            ok: true,
            status: 200,
            json: async () => [],
          } as Response;
        });

        const result = await moodleApi.getCourses();

        expect(result.data).toEqual([]);
        expect(coursesCallCount).toBe(2);
        expect(global.fetch).toHaveBeenCalledTimes(2);
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(globalThis.navigator, 'locks', originalDescriptor);
        } else {
          delete (globalThis.navigator as { locks?: unknown }).locks;
        }
      }
    });

    it('skips /auth/refresh for trailing 401 after external refresh and retries 500 or clears on post-refresh 401', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);
      let coursesCallCount = 0;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          throw new Error('Unexpected duplicate refresh call');
        }

        coursesCallCount += 1;

        if (coursesCallCount === 1) {
          // Simulate another tab refreshing before our trailing 401 is handled
          mockStorage.sessionRefreshRevision = 'own:other-tab-winner:1';

          return {
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
          } as Response;
        }

        if (coursesCallCount === 2) {
          return {
            ok: false,
            status: 500,
            statusText: 'Internal Server Error',
            json: async () => ({ message: 'Transient backend failure' }),
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          json: async () => [],
        } as Response;
      });

      const result = await moodleApi.getCourses();

      expect(result.data).toEqual([]);
      expect(coursesCallCount).toBe(3);

      resetRefreshPromiseForTests();
      delete mockStorage.sessionRefreshRevision;
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);
      let revokedCallCount = 0;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          throw new Error('Unexpected duplicate refresh call');
        }

        revokedCallCount += 1;

        if (revokedCallCount === 1) {
          mockStorage.sessionRefreshRevision = 'own:other-tab-winner:2';
        }

        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Revoked session' }),
        } as Response;
      });

      await expect(moodleApi.getCourses()).rejects.toThrow('Revoked session (HTTP 401)');
      expect(mockStorage.sessionUser).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('does not wipe a newly logged-in user session when a stale 401 fails', async () => {
      const userA = { ...refreshedSessionUser, id: 'user-a', email: 'a@karazin.ua' };
      const userB = { ...refreshedSessionUser, id: 'user-b', email: 'b@karazin.ua' };

      saveSessionUser(userA);
      mockStorage.isLoggedIn = 'true';

      let markFirstFetchStarted!: () => void;
      const firstFetchStarted = new Promise<void>((resolve) => {
        markFirstFetchStarted = resolve;
      });
      let releaseStaleResponse!: () => void;
      const staleGate = new Promise<void>((resolve) => {
        releaseStaleResponse = resolve;
      });

      global.fetch = vi.fn().mockImplementation(async () => {
        markFirstFetchStarted();
        await staleGate;

        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response;
      });

      const staleRequest = moodleApi.getCourses();

      await firstFetchStarted;

      // Simulate another tab replacing the session in shared storage without touching this tab's localGeneration.
      mockStorage.sessionRevision = 'new-tab-revision';
      mockStorage.sessionUser = JSON.stringify(userB);
      mockStorage.isLoggedIn = 'true';
      releaseStaleResponse();

      await expect(staleRequest).rejects.toThrow('Session changed during request');
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(userB);
    });

    it('does not refresh token when skipAuthRefresh option is passed', async () => {
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
      } as Response);

      class CustomClient extends ApiClient {
        fetchNoRefresh() {
          return this.request('/moodle/profile', { skipAuthRefresh: true });
        }
      }

      const custom = new CustomClient();

      await expect(custom.fetchNoRefresh()).rejects.toThrow('Unauthorized (HTTP 401)');

      const refreshCalls = vi
        .mocked(global.fetch)
        .mock.calls.filter((call) => String(call[0]).includes('/auth/refresh'));

      expect(refreshCalls).toHaveLength(0);
    });

    it('does not clear session storage when /auth/refresh fails due to network error', async () => {
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/auth/refresh')) {
          return Promise.reject(new Error('Network offline'));
        }

        return Promise.resolve({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
        } as Response);
      });

      await expect(moodleApi.getCourses()).rejects.toThrow('Network offline');
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(refreshedSessionUser);
      expect(mockStorage.isLoggedIn).toBe('true');
    });

    it('does not attempt token refresh when public login endpoint returns 401', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ statusCode: 401, message: 'Invalid credentials' }),
      } as Response);

      await expect(authApi.login('wrong@student.karazin.ua', 'wrong-pass')).rejects.toThrow(
        'Invalid credentials (HTTP 401)',
      );

      const calledUrls = vi.mocked(global.fetch).mock.calls.map((call) => call[0]);

      expect(calledUrls.some((url) => String(url).includes('/auth/refresh'))).toBe(false);
    });

    it('preserves existing signed-in session state when login or Google sign-in returns 401', async () => {
      mockStorage.isLoggedIn = 'true';
      mockStorage.sessionUser = JSON.stringify(refreshedSessionUser);

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ statusCode: 401, message: 'Invalid credentials' }),
      } as Response);

      await expect(authApi.login('wrong@student.karazin.ua', 'wrong-pass')).rejects.toThrow(
        'Invalid credentials (HTTP 401)',
      );
      await expect(authApi.loginWithGoogle('bad-id-token')).rejects.toThrow(
        'Invalid credentials (HTTP 401)',
      );

      expect(mockStorage.isLoggedIn).toBe('true');
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(refreshedSessionUser);
    });

    it('downloads Moodle attachments as blobs through the authenticated backend proxy', async () => {
      const expectedBlob = new Blob(['pdf-content'], { type: 'application/pdf' });
      const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');

      class TestTimeoutClient extends ApiClient {
        fetchBlobWithTimeout(timeoutMs: number): Promise<Blob> {
          return this.requestBlob('/moodle/files/download?url=test', { timeoutMs });
        }

        fetchJson(): Promise<{ data: unknown }> {
          return this.request('/moodle/courses');
        }
      }

      try {
        global.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          blob: async () => expectedBlob,
          json: async () => ({}),
        } as Response);

        const fileUrl = 'https://moodle.test/webservice/pluginfile.php/12/task.pdf';
        const result = await moodleApi.downloadFile(fileUrl);

        expect(result).toBe(expectedBlob);
        expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 20000);
        expect(global.fetch).toHaveBeenCalledWith(
          expect.stringContaining(`/moodle/files/download?url=${encodeURIComponent(fileUrl)}`),
          expect.objectContaining({
            headers: expect.objectContaining({
              'X-Requested-With': 'XMLHttpRequest',
            }),
            credentials: 'include',
          }),
        );

        const [, init] = vi.mocked(global.fetch).mock.calls[0];

        expect(
          (init?.headers as Record<string, string> | undefined)?.Authorization,
        ).toBeUndefined();

        timeoutSpy.mockClear();

        const testClient = new TestTimeoutClient();

        await testClient.fetchBlobWithTimeout(25000);
        expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 25000);

        timeoutSpy.mockClear();
        await testClient.fetchJson();
        expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 10000);
      } finally {
        timeoutSpy.mockRestore();
      }
    });

    it('keeps the download timeout active while reading a stalled blob body', async () => {
      let capturedSignal: AbortSignal | undefined;

      class TestSlowBodyClient extends ApiClient {
        fetchBlobWithTimeout(timeoutMs: number): Promise<Blob> {
          return this.requestBlob('/moodle/files/download?url=slow', { timeoutMs, retries: 0 });
        }
      }

      global.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal as AbortSignal | undefined;

        return {
          ok: true,
          status: 200,
          blob: () => new Promise<Blob>(() => undefined),
        } as unknown as Response;
      });

      const client = new TestSlowBodyClient();

      await expect(client.fetchBlobWithTimeout(15)).rejects.toThrow('Request timed out after 15ms');
      expect(capturedSignal?.aborted).toBe(true);
    });

    it('serializes login and token refresh under one Web Lock so stale refresh aborts without calling /auth/refresh', async () => {
      const userA = { ...refreshedSessionUser, id: 'user-a', email: 'a@karazin.ua' };
      const userB = { ...refreshedSessionUser, id: 'user-b', email: 'b@karazin.ua' };

      saveSessionUser(userA);
      mockStorage.isLoggedIn = 'true';

      const acquiredLockNames: string[] = [];
      let activeLock: Promise<void> = Promise.resolve();

      vi.stubGlobal('navigator', {
        locks: {
          request: async <T>(name: string, callback: () => Promise<T>): Promise<T> => {
            acquiredLockNames.push(name);
            const prev = activeLock;
            let release!: () => void;

            activeLock = new Promise<void>((resolve) => {
              release = resolve;
            });

            await prev;

            try {
              return await callback();
            } finally {
              release();
            }
          },
        },
      });

      let resolveLogin!: () => void;
      const loginGate = new Promise<void>((resolve) => {
        resolveLogin = resolve;
      });
      const callOrder: string[] = [];

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        callOrder.push(String(url));

        if (String(url).includes('/auth/login')) {
          await loginGate;

          return {
            ok: true,
            status: 200,
            json: async () => ({ user: userB }),
          } as Response;
        }

        if (String(url).includes('/moodle/courses')) {
          return {
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({ user: userA }),
        } as Response;
      });

      const loginPromise = authApi.login('b@karazin.ua', 'Pass123!');
      const staleCoursesPromise = moodleApi.getCourses();

      await Promise.resolve();
      await Promise.resolve();
      resolveLogin();

      await loginPromise;
      await expect(staleCoursesPromise).rejects.toThrow('Session changed during token refresh');

      expect(acquiredLockNames).toEqual(['universe:auth-cookie', 'universe:auth-cookie']);
      expect(callOrder.some((url) => url.includes('/auth/refresh'))).toBe(false);
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(userB);
    });

    it('falls back to a localStorage lease lock when navigator.locks is unavailable', async () => {
      vi.stubGlobal('navigator', {});
      mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK] = JSON.stringify({
        owner: 'other-tab-owner',
        expiresAt: Date.now() + 5000,
      });

      let loginResolved = false;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ user: refreshedSessionUser }),
      } as Response);

      const loginPromise = authApi.login('student@karazin.ua', 'Pass123!').then((res) => {
        loginResolved = true;

        return res;
      });

      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(loginResolved).toBe(false);

      delete mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK];
      await loginPromise;

      expect(loginResolved).toBe(true);
      expect(mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK]).toBeUndefined();
    });

    it('takes over an expired localStorage lease lock immediately', async () => {
      vi.stubGlobal('navigator', {});
      mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK] = JSON.stringify({
        owner: 'stale-tab-owner',
        expiresAt: Date.now() - 10,
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ user: refreshedSessionUser }),
      } as Response);

      const response = await authApi.login('student@karazin.ua', 'Pass123!');

      expect(response.data.user).toEqual(refreshedSessionUser);
      expect(mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK]).toBeUndefined();
    });

    it('falls back immediately when localStorage cannot persist or verify the lease lock', async () => {
      vi.stubGlobal('navigator', {});
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ user: refreshedSessionUser }),
      } as Response);

      vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
        throw new Error('QuotaExceededError');
      });

      const writeFailResponse = await authApi.login('student@karazin.ua', 'Pass123!');

      expect(writeFailResponse.data.user).toEqual(refreshedSessionUser);

      vi.mocked(localStorage.setItem).mockImplementationOnce(() => undefined);

      const unverifiedResponse = await authApi.login('student@karazin.ua', 'Pass123!');

      expect(unverifiedResponse.data.user).toEqual(refreshedSessionUser);
      expect(mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK]).toBeUndefined();
    });

    it('rejects after the storage lease TTL deadline without running or clearing another tab active lock', async () => {
      vi.useFakeTimers();

      try {
        vi.stubGlobal('navigator', {});
        const activeLockValue = JSON.stringify({
          owner: 'active-other-tab',
          expiresAt: Date.now() + 20_000,
        });

        mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK] = activeLockValue;

        global.fetch = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ user: refreshedSessionUser }),
        } as Response);

        const loginPromise = authApi.login('student@karazin.ua', 'Pass123!');
        const rejection = expect(loginPromise).rejects.toThrow(
          'Timed out waiting for cross-tab auth lock',
        );

        await vi.advanceTimersByTimeAsync(15_050);

        await rejection;

        expect(global.fetch).not.toHaveBeenCalled();
        expect(mockStorage[STORAGE_KEYS.AUTH_COOKIE_LOCK]).toBe(activeLockValue);
      } finally {
        vi.useRealTimers();
      }
    });

    it('refreshes expired cookies before retrying linkMoodleAccount without deadlocking the cookie lock', async () => {
      vi.stubGlobal('navigator', {});
      saveSessionUser({ ...refreshedSessionUser, isLinked: false });
      mockStorage.isLoggedIn = 'true';

      let linkAttempts = 0;

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes('/auth/refresh')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ user: { ...refreshedSessionUser, isLinked: false } }),
          } as Response;
        }

        if (String(url).includes('/auth/moodle/link')) {
          linkAttempts += 1;

          if (linkAttempts === 1) {
            return {
              ok: false,
              status: 401,
              statusText: 'Unauthorized',
              json: async () => ({ statusCode: 401, message: 'Unauthorized' }),
            } as Response;
          }

          return {
            ok: true,
            status: 200,
            json: async () => ({
              isLinked: true,
              user: { ...refreshedSessionUser, isLinked: true },
            }),
          } as Response;
        }

        return { ok: true, status: 200, json: async () => ({}) } as Response;
      });

      const response = await authApi.linkMoodleAccount('student', 'secret');

      expect(response.data.isLinked).toBe(true);
      expect(linkAttempts).toBe(2);
      expect(JSON.parse(mockStorage.sessionUser).isLinked).toBe(true);
    });

    it('aborts linkMoodleAccount before issuing POST when another tab switches sessions while waiting on the lock', async () => {
      const userA = {
        ...refreshedSessionUser,
        id: 'user-a',
        email: 'a@karazin.ua',
        isLinked: false,
      };
      const userB = {
        ...refreshedSessionUser,
        id: 'user-b',
        email: 'b@karazin.ua',
        isLinked: false,
      };

      saveSessionUser(userA);
      mockStorage.isLoggedIn = 'true';

      let releaseExternalLock!: () => void;
      const externalLockGate = new Promise<void>((resolve) => {
        releaseExternalLock = resolve;
      });

      vi.stubGlobal('navigator', {
        locks: {
          request: async <T>(_name: string, callback: () => Promise<T>): Promise<T> => {
            await externalLockGate;

            return callback();
          },
        },
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ isLinked: true, user: { ...userB, isLinked: true } }),
      } as Response);

      const linkPromise = authApi.linkMoodleAccount('studentA', 'secretA');

      await Promise.resolve();
      await Promise.resolve();

      // Simulate another tab signing in as userB via shared storage without advancing localGeneration
      mockStorage.sessionRevision = 'external-tab-rev-b';
      mockStorage.sessionUser = JSON.stringify(userB);
      releaseExternalLock();

      await expect(linkPromise).rejects.toThrow('Session changed during request');

      const calledUrls = vi.mocked(global.fetch).mock.calls.map((call) => String(call[0]));

      expect(calledUrls.some((url) => url.includes('/auth/moodle/link'))).toBe(false);
      expect(JSON.parse(mockStorage.sessionUser)).toEqual(userB);
    });
  });

  describe('getErrorMessage', () => {
    it('strips trailing HTTP status codes from error messages', () => {
      expect(getErrorMessage(new Error('Access denied (HTTP 403)'), 'Fallback')).toBe(
        'Access denied',
      );
      expect(
        getErrorMessage(
          { response: { data: { message: 'Already exists (HTTP 409)' } } },
          'Fallback',
        ),
      ).toBe('Already exists');
    });

    it('returns localized fallback when only a transport HTTP error string is available', () => {
      expect(getErrorMessage(new Error('HTTP error 403: Forbidden'), 'Sign in failed')).toBe(
        'Sign in failed',
      );
      expect(getErrorMessage(null, 'Sign in failed')).toBe('Sign in failed');
    });
  });
});
