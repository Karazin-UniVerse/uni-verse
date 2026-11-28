export const BCRYPT_SALT_ROUNDS = 12;

export const JWT_ALGORITHM = 'HS256';

// shortcut: in-memory storage makes both limits per instance; see "Credential rate limit" in docs/tech-debt.md.
export const CREDENTIALS_THROTTLE = { ttl: 60_000, limit: 10 } as const;

// Caps one guess against many logins. Kept high because a whole campus can share one NAT address.
export const CREDENTIALS_IP_THROTTLE = {
  name: 'ip',
  ttl: 10 * 60_000,
  limit: 100,
} as const;
