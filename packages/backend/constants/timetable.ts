// shortcut: in-memory storage makes the limit per instance; mirrors CREDENTIALS_THROTTLE in constants/auth.ts.
export const FEED_THROTTLE = { ttl: 60_000, limit: 60 } as const;
