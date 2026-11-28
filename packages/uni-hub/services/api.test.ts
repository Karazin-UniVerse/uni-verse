import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildQueryString, authApi, moodleApi, ApiClient, getErrorMessage } from './api';
import { resetRefreshPromiseForTests } from './api.request';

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
    it('login should send POST to /auth/login and save tokens to localStorage', async () => {
      const mockResponseData = {
        access_token: 'jwt-access-token-12345',
        refresh_token: 'jwt-refresh-token-12345',
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponseData,
      } as Response);

      const response = await authApi.login('student@karazin.ua', 'SecretPass123!');

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(response.data).toEqual(mockResponseData);
      expect(mockStorage.accessToken).toBe('jwt-access-token-12345');
      expect(mockStorage.isLoggedIn).toBe('true');
    });

    it('logout should call /auth/logout and clear tokens from localStorage', async () => {
      mockStorage.accessToken = 'jwt-token-to-remove';
      mockStorage.isLoggedIn = 'true';

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ message: 'Logged out successfully' }),
      } as Response);

      await authApi.logout();

      expect(mockStorage.accessToken).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
      expect(mockStorage.isMoodleLinked).toBeUndefined();
    });

    it('loginWithGoogle should send POST to /auth/google with idToken', async () => {
      const mockGoogleResponse = {
        access_token: 'google-jwt-access-token',
        isLinked: true,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGoogleResponse,
      } as Response);

      const response = await authApi.loginWithGoogle('mock-id-token-abc');

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(response.data).toEqual(mockGoogleResponse);
      expect(mockStorage.accessToken).toBe('google-jwt-access-token');
      expect(mockStorage.isLoggedIn).toBe('true');
      expect(mockStorage.isMoodleLinked).toBe('true');

      const call = vi.mocked(global.fetch).mock.calls[0];

      expect(call[0]).toContain('/auth/google');
      expect(call[1]?.body).toBe(JSON.stringify({ idToken: 'mock-id-token-abc' }));
    });

    it('loginWithGoogle with isLinked: false should store token and mark isMoodleLinked as false', async () => {
      const mockGoogleResponse = {
        access_token: 'unlinked-jwt-token',
        isLinked: false,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGoogleResponse,
      } as Response);

      const response = await authApi.loginWithGoogle('mock-id-token-unlinked');

      expect(response.data).toEqual(mockGoogleResponse);
      expect(mockStorage.accessToken).toBe('unlinked-jwt-token');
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

    it('linkMoodleAccount should send POST to /auth/moodle/link with credentials', async () => {
      const mockLinkResponse = {
        access_token: 'linked-jwt-token',
        isLinked: true,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockLinkResponse,
      } as Response);

      const response = await authApi.linkMoodleAccount('moodle.student', 'SecretPassword');

      expect(response.data).toEqual(mockLinkResponse);
      expect(mockStorage.accessToken).toBe('linked-jwt-token');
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
    it('automatically refreshes token on 401 and retries original request with new access token', async () => {
      mockStorage.accessToken = 'expired-token';

      const mockCourses = [{ id: 101, fullname: 'Основи програмування' }];

      global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/auth/refresh')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'fresh-token' }),
          } as Response);
        }

        if (url.includes('/moodle/courses')) {
          const authHeader = (init?.headers as Record<string, string>)?.Authorization;

          if (authHeader === 'Bearer fresh-token') {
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
      expect(mockStorage.accessToken).toBe('fresh-token');

      const fetchCalls = vi.mocked(global.fetch).mock.calls;

      expect(fetchCalls).toHaveLength(3);
      expect(fetchCalls[0][0]).toContain('/moodle/courses');
      expect(fetchCalls[1][0]).toContain('/auth/refresh');
      expect(fetchCalls[2][0]).toContain('/moodle/courses');
      expect((fetchCalls[2][1]?.headers as Record<string, string>)?.Authorization).toBe(
        'Bearer fresh-token',
      );
    });

    it('deduplicates concurrent 401 requests to a single /auth/refresh call', async () => {
      mockStorage.accessToken = 'expired-token';

      let refreshCallCount = 0;

      global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes('/auth/refresh')) {
          refreshCallCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 20));

          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'concurrent-fresh-token' }),
          } as Response;
        }

        const authHeader = (init?.headers as Record<string, string>)?.Authorization;

        if (authHeader === 'Bearer concurrent-fresh-token') {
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
      expect(mockStorage.accessToken).toBe('concurrent-fresh-token');
    });

    it('clears session storage and throws 401 when /auth/refresh returns 401', async () => {
      mockStorage.accessToken = 'expired-token';
      mockStorage.isLoggedIn = 'true';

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
      expect(mockStorage.accessToken).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('clears session storage and throws 403 when /auth/refresh returns 403 Forbidden', async () => {
      mockStorage.accessToken = 'invalidated-token';
      mockStorage.isLoggedIn = 'true';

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
      expect(mockStorage.accessToken).toBeUndefined();
      expect(mockStorage.isLoggedIn).toBeUndefined();
    });

    it('reuses refreshed token from storage when a trailing 401 request completes after refresh', async () => {
      mockStorage.accessToken = 'expired-token';

      let refreshCallCount = 0;

      global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes('/auth/refresh')) {
          refreshCallCount += 1;

          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'trailing-fresh-token' }),
          } as Response;
        }

        const authHeader = (init?.headers as Record<string, string>)?.Authorization;

        if (authHeader === 'Bearer trailing-fresh-token') {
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

      // First request refreshes the token to 'trailing-fresh-token'
      await moodleApi.getCourses();
      expect(refreshCallCount).toBe(1);
      expect(mockStorage.accessToken).toBe('trailing-fresh-token');

      // Now a trailing in-flight request arrives whose initial attempt carried 'expired-token'
      const trailingResult = await moodleApi.getGrades();

      expect(trailingResult.data).toEqual([]);
      // Should NOT have triggered a second refresh call
      expect(refreshCallCount).toBe(1);
    });

    it('does not refresh token when skipAuthRefresh option is passed', async () => {
      mockStorage.accessToken = 'expired-token';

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
      mockStorage.accessToken = 'valid-token-before-offline';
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
      expect(mockStorage.accessToken).toBe('valid-token-before-offline');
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

    it('downloads Moodle attachments as blobs through the authenticated backend proxy', async () => {
      mockStorage.accessToken = 'jwt-access-token';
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
              Authorization: 'Bearer jwt-access-token',
            }),
            credentials: 'include',
          }),
        );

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
