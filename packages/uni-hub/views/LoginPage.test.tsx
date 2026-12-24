import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { createAppProvidersWrapper, setTestFeatureFlags } from '@uni-hub/utils/test-utils';
import LoginPage from './LoginPage';
import { STORAGE_KEYS } from '@core/constants/storage';

const mockPush = vi.fn();
const mockAuthApi = vi.hoisted(() => ({
  loginWithGoogle: vi.fn(),
  linkMoodleAccount: vi.fn(),
  logout: vi.fn(),
}));

const MOCK_GOOGLE_TOKEN = `header.${btoa(
  JSON.stringify({ name: 'Test Student', email: 'test@karazin.ua' }),
)}.signature`;

let googleCallback: ((response: { credential?: string }) => void) | undefined;

function setupGoogleIdentityStub(token: string = MOCK_GOOGLE_TOKEN) {
  googleCallback = undefined;

  window.google = {
    accounts: {
      id: {
        initialize: vi.fn(({ callback }: { callback: (res: { credential?: string }) => void }) => {
          googleCallback = callback;
        }),
        renderButton: vi.fn((container: HTMLElement) => {
          const btn = document.createElement('button');

          btn.type = 'button';
          btn.setAttribute('data-testid', 'google-btn');
          btn.addEventListener('click', () => {
            googleCallback?.({ credential: token });
          });
          container.appendChild(btn);
        }),
      },
    },
  } as unknown as typeof window.google;
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/script', () => ({
  default: () => null,
}));

vi.mock('@uni-hub/services/api.auth', () => ({
  authApi: mockAuthApi,
}));

function renderLoginPage() {
  return render(<LoginPage />, {
    wrapper: createAppProvidersWrapper(),
  });
}

describe('LoginPage Google SSO Moodle integration bypass and authentication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupGoogleIdentityStub();
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'test-client-id';
    window.localStorage.clear();
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    delete (window as unknown as { google?: unknown }).google;
    window.localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    act(() => {
      window.dispatchEvent(new Event('language-change'));
    });
    window.localStorage.clear();
  });

  it('should render corporate login notice and Google login button on initial view', () => {
    renderLoginPage();

    expect(screen.getByRole('note')).toHaveTextContent(/корпоративним акаунтом/i);
    expect(screen.getByTestId('google-btn')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Пароль')).not.toBeInTheDocument();
  });

  it('should set isLoggedIn = true and redirect to / without requiring Moodle link when isMoodleIntegrationEnabled is false', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: false });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBe('true');
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('false');
    expect(window.localStorage.getItem(STORAGE_KEYS.USER_NAME)).toBe('Test Student');
    expect(mockPush).toHaveBeenCalledWith('/');
    expect(screen.getByText('Вхід виконано успішно')).toBeInTheDocument();
  });

  it('should fall back to email username when Google claims omit name fields', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: false });

    const tokenWithoutName = `header.${btoa(
      JSON.stringify({ email: 'nameless.student@karazin.ua' }),
    )}.signature`;

    setupGoogleIdentityStub(tokenWithoutName);

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBe('true');
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.USER_NAME)).toBe('nameless.student');
    expect(window.localStorage.getItem(STORAGE_KEYS.USER_EMAIL)).toBe(
      'nameless.student@karazin.ua',
    );
  });

  it('should not set isLoggedIn and not redirect to / when isMoodleIntegrationEnabled is true and account is unlinked', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(window.localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('false');
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /прив’язати moodle/i })).toBeInTheDocument();
  });

  it('should show error toast on Google login failure', async () => {
    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockRejectedValueOnce(new Error('Помилка сервера Google'));

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(screen.getAllByText('Помилка сервера Google').length).toBeGreaterThanOrEqual(1);
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('should display localized corporate domain error and re-translate it when switching language', async () => {
    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockRejectedValueOnce(
      new Error('login.errors.corporateDomainRequired (HTTP 403)'),
    );

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(
        screen.getAllByText(
          'Увійдіть із корпоративної пошти під доменом @student.karazin.ua або @karazin.ua',
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });

    expect(screen.queryByText(/HTTP 403/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /мова інтерфейсу/i }));
    await user.click(screen.getByText('English'));

    await waitFor(() => {
      expect(
        screen.getByText(
          'Sign in with your corporate email on the @student.karazin.ua or @karazin.ua domain',
        ),
      ).toBeInTheDocument();
    });
  });

  it('should set isLoggedIn = true and redirect to / when isMoodleIntegrationEnabled is true and account is already linked', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: true },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBe('true');
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('true');
    expect(window.localStorage.getItem(STORAGE_KEYS.USER_NAME)).toBe('Test Student');
    expect(mockPush).toHaveBeenCalledWith('/');
    expect(screen.getByText('Вхід виконано успішно')).toBeInTheDocument();
  });

  it('should allow linking Moodle account when user enters credentials on link screen', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });
    mockAuthApi.linkMoodleAccount.mockResolvedValueOnce({});

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Логін у Moodle')).toBeInTheDocument();
    });

    await user.type(screen.getByPlaceholderText('Логін у Moodle'), 'moodleuser');
    await user.type(screen.getByPlaceholderText('Пароль'), 'moodlepassword');

    await user.click(screen.getByRole('button', { name: /прив’язати moodle/i }));

    await waitFor(() => {
      expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBe('true');
    });

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('true');
    expect(window.localStorage.getItem(STORAGE_KEYS.USER_NAME)).toBe('Test Student');
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  it('should allow skipping Moodle link and redirect to /', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /пропустити/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /пропустити/i }));

    expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).toBe('true');
    expect(window.localStorage.getItem(STORAGE_KEYS.IS_MOODLE_LINKED)).toBe('false');
    expect(window.localStorage.getItem(STORAGE_KEYS.USER_NAME)).toBe('Test Student');
    expect(mockPush).toHaveBeenCalledWith('/');
    expect(screen.getByText('Вхід виконано успішно')).toBeInTheDocument();
  });

  it('should cancel Moodle linking and return to login form', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /повернутися до входу/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /повернутися до входу/i }));

    await waitFor(() => {
      expect(mockAuthApi.logout).toHaveBeenCalledTimes(1);
      expect(screen.queryByPlaceholderText('Логін у Moodle')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(/корпоративним акаунтом/i);
      expect(screen.getByTestId('google-btn')).toBeInTheDocument();
    });
  });

  it('keeps Moodle linking form and cancel action available when cancel logout fails, allowing retry', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();

    mockAuthApi.loginWithGoogle.mockResolvedValueOnce({
      data: { isLinked: false },
    });
    mockAuthApi.logout
      .mockRejectedValueOnce(new Error('Logout failed'))
      .mockResolvedValueOnce(undefined);

    renderLoginPage();

    await user.click(screen.getByTestId('google-btn'));

    const cancelButton = await screen.findByRole('button', { name: /повернутися до входу/i });

    await user.click(cancelButton);

    await waitFor(() => {
      expect(mockAuthApi.logout).toHaveBeenCalledTimes(1);
      expect(
        screen.getAllByText('Не вдалося вийти з акаунта. Спробуйте ще раз.').length,
      ).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getByPlaceholderText('Логін у Moodle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /повернутися до входу/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /повернутися до входу/i }));

    await waitFor(() => {
      expect(mockAuthApi.logout).toHaveBeenCalledTimes(2);
      expect(screen.queryByPlaceholderText('Логін у Moodle')).not.toBeInTheDocument();
    });
  });

  it('should show error message when GoogleLoginButton triggers onError', async () => {
    renderLoginPage();

    expect(googleCallback).toBeDefined();

    act(() => {
      googleCallback?.({});
    });

    await waitFor(() => {
      expect(screen.getByText('Помилка входу через Google')).toBeInTheDocument();
    });
  });

  it('should render configuration warning when NEXT_PUBLIC_GOOGLE_CLIENT_ID is missing', () => {
    delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

    renderLoginPage();

    expect(screen.queryByTestId('google-btn')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Сервіс авторизації Google тимчасово недоступний (клієнтський ID не налаштовано)',
      ),
    ).toBeInTheDocument();
  });
});
