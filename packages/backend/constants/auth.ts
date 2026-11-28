export const BCRYPT_SALT_ROUNDS = 12;

export const JWT_ALGORITHM = 'HS256';

// shortcut: in-memory storage makes the limit per instance; see "Credential rate limit" in docs/tech-debt.md.
export const CREDENTIALS_THROTTLE = { ttl: 60_000, limit: 10 } as const;
