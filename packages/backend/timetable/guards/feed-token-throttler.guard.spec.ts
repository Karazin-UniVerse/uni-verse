import type { Request } from 'express';
import { FeedTokenThrottlerGuard } from './feed-token-throttler.guard';

type GuardInternals = {
  getTracker: (request: Request) => Promise<string>;
};

const guard = Object.create(
  FeedTokenThrottlerGuard.prototype,
) as GuardInternals;

function trackerFor(
  token: unknown,
  extras?: Partial<Pick<Request, 'headers' | 'ip'>>,
): Promise<string> {
  return guard.getTracker({
    params: { token },
    ...extras,
  } as unknown as Request);
}

describe('FeedTokenThrottlerGuard', () => {
  it('produces distinct SHA-256 hex keys for different tokens without exposing the raw token', async () => {
    const tokenA = 'feed-token-alpha-1234567890';
    const tokenB = 'feed-token-beta-0987654321';

    const keyA = await trackerFor(tokenA);
    const keyARepeat = await trackerFor(tokenA);
    const keyB = await trackerFor(tokenB);

    expect(keyA).toBe(keyARepeat);
    expect(keyA).not.toBe(keyB);
    expect(keyA).toMatch(/^[a-f0-9]{64}$/);
    expect(keyA).not.toBe(tokenA);
    expect(keyA).not.toContain(tokenA);
  });

  it('ignores spoofable client IP headers', async () => {
    const token = 'feed-token-shared-1234567890';

    const first = await trackerFor(token, {
      headers: { 'x-forwarded-for': '1.2.3.4' },
      ip: '5.6.7.8',
    });
    const second = await trackerFor(token, {
      headers: { 'x-forwarded-for': '9.9.9.9' },
      ip: '10.0.0.1',
    });

    expect(first).toBe(second);
  });

  it('caps the token length at 128 characters before hashing', async () => {
    const prefix = 'a'.repeat(128);
    const base = await trackerFor(`${prefix}-suffix-one`);
    const samePrefix = await trackerFor(`${prefix}-suffix-two`);
    const differentPrefix = await trackerFor(`${'a'.repeat(127)}b-suffix-one`);

    expect(base).toBe(samePrefix);
    expect(base).not.toBe(differentPrefix);
  });

  it('falls back to anonymous when token is missing, empty, or not a string', async () => {
    await expect(trackerFor(undefined)).resolves.toBe('anonymous');
    await expect(trackerFor('')).resolves.toBe('anonymous');
    await expect(trackerFor(['token-a'])).resolves.toBe('anonymous');
  });
});
