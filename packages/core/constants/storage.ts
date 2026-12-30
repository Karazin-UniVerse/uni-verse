export const STORAGE_KEYS = {
  IS_LOGGED_IN: 'isLoggedIn',
  IS_MOODLE_LINKED: 'isMoodleLinked',
  USER_EMAIL: 'userEmail',
  USER_NAME: 'username',
  SESSION_USER: 'sessionUser',
  AUTH_PROVIDER: 'authProvider',
  ACCESS_TOKEN: 'accessToken',
  MOODLE_TOKEN: 'moodleToken',
  DASHBOARD_DATA: 'universe_dashboard_data',
  LAST_SYNC_TIME: 'universe_last_sync_time',
  LEGACY_STUDENT_PROFILE: 'universe_student_profile',
  STUDENT_PROFILE: 'universe_student_profile_v2',
  LANG: 'universe-lang',
  THEME: 'universe-theme',
  AUTH_COOKIE_LOCK: 'universe:auth-cookie-lock',
  SESSION_REVISION: 'sessionRevision',
  SESSION_REFRESH_REVISION: 'sessionRefreshRevision',
  FEATURE_OVERRIDES: 'universe_feature_overrides',
  GAMIFICATION: 'universe-gamification',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];
