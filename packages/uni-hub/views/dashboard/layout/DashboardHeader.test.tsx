import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGamificationStore } from '@uni-hub/store/useGamificationStore';
import { authApi } from '@uni-hub/services/api';
import { LinkMoodleMode } from '@uni-hub/components/auth';
import { createAppProvidersWrapper, setTestFeatureFlags } from '@uni-hub/utils/test-utils';
import type { Notification } from '@core/types/moodle';
import { fallbackStudentProfile } from '@uni-hub/utils/test-fixtures';
import type { DashboardHeaderProps } from '../types';
import { DashboardHeader } from './DashboardHeader';
import { STORAGE_KEYS } from '@core/constants/storage';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

const mockNotifications: Notification[] = [
  {
    id: 1,
    subject: 'Тестове сповіщення 1',
    message: '<p>Повідомлення 1</p>',
    timecreated: 1700000000,
    read: false,
  },
  {
    id: 2,
    subject: 'Тестове сповіщення 2',
    message: '<p>Повідомлення 2</p>',
    timecreated: 1700000100,
    read: false,
  },
];

const defaultProps: DashboardHeaderProps = {
  onOpenMobileMenu: vi.fn(),
  mobileMenuOpen: false,
  soundEnabled: true,
  onToggleSound: vi.fn(),
  notifications: [],
  unreadCount: 0,
  activeStudentProfile: fallbackStudentProfile,
  isMoodleLinked: true,
};

const renderHeader = (props: Partial<DashboardHeaderProps> = {}) => {
  return render(<DashboardHeader {...defaultProps} {...props} />, {
    wrapper: createAppProvidersWrapper(),
  });
};

describe('DashboardHeader', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.location.href = 'http://localhost/';
    window.localStorage.clear();

    useGamificationStore.setState({
      currentStreak: 0,
      lastActiveDate: null,
      unlockedBadges: [],
    });
  });

  it('should render header with mobile menu button, notifications, and user dropdown', () => {
    const { rerender } = renderHeader({
      notifications: mockNotifications,
      unreadCount: 2,
      mobileMenuOpen: false,
    });

    const mobileMenuBtn = screen.getByRole('button', { name: /відкрити меню/i });
    const notificationsBtn = screen.getByRole('button', { name: /сповіщення/i });
    const userMenuBtn = screen.getByRole('button', { name: /меню профілю користувача/i });
    const soundBtn = screen.getByRole('button', { name: /вимкнути звук/i });

    expect(mobileMenuBtn).toBeInTheDocument();
    expect(mobileMenuBtn).toHaveAttribute('aria-expanded', 'false');
    expect(mobileMenuBtn).toHaveAttribute('aria-controls', 'dashboard-sidebar');

    expect(notificationsBtn).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();

    expect(userMenuBtn).toBeInTheDocument();
    expect(screen.getByText(fallbackStudentProfile.fullName)).toBeInTheDocument();

    expect(soundBtn).toBeInTheDocument();

    rerender(
      <DashboardHeader
        {...defaultProps}
        notifications={mockNotifications}
        unreadCount={2}
        mobileMenuOpen={true}
      />,
    );

    expect(screen.getByRole('button', { name: /відкрити меню/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('should call onOpenMobileMenu when mobile menu button is clicked', async () => {
    const user = userEvent.setup();
    const onOpenMobileMenu = vi.fn();

    renderHeader({ onOpenMobileMenu });

    const mobileMenuBtn = screen.getByRole('button', { name: /відкрити меню/i });

    await user.click(mobileMenuBtn);

    expect(onOpenMobileMenu).toHaveBeenCalledTimes(1);
  });

  it('should toggle sound when sound toggle button is clicked', async () => {
    const user = userEvent.setup();
    const onToggleSound = vi.fn();

    const { rerender } = renderHeader({
      soundEnabled: true,
      onToggleSound,
    });

    const muteBtn = screen.getByRole('button', { name: /вимкнути звук/i });

    await user.click(muteBtn);

    expect(onToggleSound).toHaveBeenCalledTimes(1);

    rerender(
      <DashboardHeader {...defaultProps} soundEnabled={false} onToggleSound={onToggleSound} />,
    );

    const unmuteBtn = screen.getByRole('button', { name: /увімкнути звук/i });

    await user.click(unmuteBtn);

    expect(onToggleSound).toHaveBeenCalledTimes(2);
  });

  it('should render streak badge and dev feature panel when feature panel is enabled', () => {
    setTestFeatureFlags({ isFeaturePanelEnabled: true });
    useGamificationStore.setState({ currentStreak: 5 });

    renderHeader();

    expect(screen.getByText('5')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /відкрити панель перемикачів функцій/i }),
    ).toBeInTheDocument();
  });

  it('should not render dev feature panel when feature panel is disabled', () => {
    setTestFeatureFlags({ isFeaturePanelEnabled: false });
    useGamificationStore.setState({ currentStreak: 3 });

    renderHeader();

    expect(screen.getByText('3')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /відкрити панель перемикачів функцій/i }),
    ).not.toBeInTheDocument();
  });

  it('should handle logout and redirect to /login', async () => {
    const user = userEvent.setup();
    const logoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);

    renderHeader();

    const userMenuButton = screen.getByRole('button', { name: /меню профілю користувача/i });

    await user.click(userMenuButton);

    const logoutButton = screen.getByRole('button', { name: /вийти/i });

    await user.click(logoutButton);

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(window.location.href).toContain('/login');
    });
  });

  it('should keep localStorage and the current page when logout API call fails', async () => {
    const user = userEvent.setup();

    window.localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'test-token');
    window.localStorage.setItem(STORAGE_KEYS.SESSION_USER, JSON.stringify({ id: 'u1' }));
    window.localStorage.setItem(STORAGE_KEYS.IS_LOGGED_IN, 'true');
    window.localStorage.setItem(STORAGE_KEYS.MOODLE_TOKEN, 'test-moodle');
    window.localStorage.setItem(STORAGE_KEYS.STUDENT_PROFILE, '{"fullName":"Previous Account"}');
    window.localStorage.setItem(STORAGE_KEYS.DASHBOARD_DATA, '{"courses":[]}');
    window.localStorage.setItem(STORAGE_KEYS.LAST_SYNC_TIME, '123456789');

    const originalUrl = window.location.href;
    const logoutSpy = vi
      .spyOn(authApi, 'logout')
      .mockRejectedValue(new Error('Logout network error'));

    renderHeader();

    const userMenuButton = screen.getByRole('button', { name: /меню профілю користувача/i });

    await user.click(userMenuButton);

    const logoutButton = screen.getByRole('button', { name: /вийти/i });

    await user.click(logoutButton);

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText('Не вдалося вийти з акаунта. Спробуйте ще раз.'),
    ).toBeInTheDocument();
    expect(window.location.href).toBe(originalUrl);
    expect(window.localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.SESSION_USER)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.IS_LOGGED_IN)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.MOODLE_TOKEN)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.STUDENT_PROFILE)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.DASHBOARD_DATA)).not.toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEYS.LAST_SYNC_TIME)).not.toBeNull();
  });

  it('should pass moodle link and unlink callbacks to user dropdown', async () => {
    setTestFeatureFlags({ isMoodleIntegrationEnabled: true });

    const user = userEvent.setup();
    const onOpenLinkMoodle = vi.fn();
    const onOpenUnlinkMoodle = vi.fn();

    const { rerender } = renderHeader({
      isMoodleLinked: true,
      onOpenLinkMoodle,
      onOpenUnlinkMoodle,
    });

    const userMenuButton = screen.getByRole('button', { name: /меню профілю користувача/i });

    await user.click(userMenuButton);

    const changeAccountBtn = screen.getByRole('button', { name: /змінити акаунт/i });

    await user.click(changeAccountBtn);

    expect(onOpenLinkMoodle).toHaveBeenCalledWith(LinkMoodleMode.CHANGE);

    await user.click(userMenuButton);

    const disconnectBtn = screen.getByRole('button', { name: /від'єднати/i });

    await user.click(disconnectBtn);

    expect(onOpenUnlinkMoodle).toHaveBeenCalledTimes(1);

    rerender(
      <DashboardHeader
        {...defaultProps}
        isMoodleLinked={false}
        onOpenLinkMoodle={onOpenLinkMoodle}
        onOpenUnlinkMoodle={onOpenUnlinkMoodle}
      />,
    );

    await user.click(userMenuButton);

    const connectBtn = screen.getByRole('button', { name: /підключити moodle/i });

    await user.click(connectBtn);

    expect(onOpenLinkMoodle).toHaveBeenCalledWith(LinkMoodleMode.CONNECT);
  });
});
