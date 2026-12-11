import type { AuthResponse, GoogleAuthResponse } from '@core/types/auth';
import { AUTH_ROUTES } from '@core/constants/routes';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';
import { ApiClient } from './api.request';
import {
  assertSessionBoundary,
  clearUserSessionStorage,
  getSessionGeneration,
  saveSessionUser,
  startSession,
} from './api.session';

export class AuthApi extends ApiClient {
  async login(email: string, password: string): Promise<{ data: AuthResponse }> {
    return this.runWithAuthCookieLock(async () => {
      const response = await this.request<AuthResponse>(`/auth/${AUTH_ROUTES.LOGIN}`, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        retries: 0,
      });

      if (response.data?.user) {
        startSession(response.data.user);
        safeLocalStorage.setItem(STORAGE_KEYS.IS_LOGGED_IN, 'true');
        safeLocalStorage.setItem(
          STORAGE_KEYS.IS_MOODLE_LINKED,
          String(response.data.user.isLinked),
        );
        safeLocalStorage.setItem(STORAGE_KEYS.USER_EMAIL, response.data.user.email || email);
      }

      return response;
    });
  }

  async loginWithGoogle(idToken: string): Promise<{ data: GoogleAuthResponse }> {
    return this.runWithAuthCookieLock(async () => {
      const response = await this.request<GoogleAuthResponse>(`/auth/${AUTH_ROUTES.GOOGLE}`, {
        method: 'POST',
        body: JSON.stringify({ idToken }),
        retries: 0,
      });

      if (response.data?.user) {
        startSession(response.data.user);

        if (response.data.isLinked) {
          safeLocalStorage.setItem(STORAGE_KEYS.IS_LOGGED_IN, 'true');
          safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'true');
        } else {
          safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'false');
        }
      }

      return response;
    });
  }

  async linkMoodleAccount(
    username: string,
    password: string,
  ): Promise<{ data: GoogleAuthResponse }> {
    return this.requestSerializedCookieMutation<GoogleAuthResponse>(
      `/auth/${AUTH_ROUTES.MOODLE_LINK}`,
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
        retries: 0,
      },
      (data) => {
        if (!data?.user) {
          return;
        }

        saveSessionUser(data.user);

        if (data.isLinked) {
          safeLocalStorage.setItem(STORAGE_KEYS.IS_LOGGED_IN, 'true');
          safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'true');
          safeLocalStorage.removeItem(STORAGE_KEYS.DASHBOARD_DATA);
          safeLocalStorage.removeItem(STORAGE_KEYS.LAST_SYNC_TIME);
        }
      },
    );
  }

  async unlinkMoodleAccount(): Promise<{ data: GoogleAuthResponse }> {
    return this.requestSerializedCookieMutation<GoogleAuthResponse>(
      `/auth/${AUTH_ROUTES.MOODLE_UNLINK}`,
      {
        method: 'POST',
        retries: 0,
      },
      (data) => {
        if (!data?.user) {
          return;
        }

        saveSessionUser(data.user);
        safeLocalStorage.setItem(STORAGE_KEYS.IS_MOODLE_LINKED, 'false');
        safeLocalStorage.removeItem(STORAGE_KEYS.MOODLE_TOKEN);
        safeLocalStorage.removeItem(STORAGE_KEYS.DASHBOARD_DATA);
        safeLocalStorage.removeItem(STORAGE_KEYS.LAST_SYNC_TIME);
      },
    );
  }

  async logout(): Promise<void> {
    const generation = getSessionGeneration();

    await this.runWithAuthCookieLock(async () => {
      assertSessionBoundary(generation, 'logout');
      await this.request(`/auth/${AUTH_ROUTES.LOGOUT}`, { method: 'POST', retries: 0 });
      assertSessionBoundary(generation, 'logout');
      clearUserSessionStorage();
    });
  }
}

export const authApi = new AuthApi();
