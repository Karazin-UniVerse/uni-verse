import { afterEach, describe, expect, it, vi } from 'vitest';
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';

async function getHeaders(path: string, nodeEnv: string): Promise<Headers> {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);

  const { default: nextConfig } = await import('./next.config');
  const response = await unstable_getResponseFromNextConfig({
    url: `https://universe.test${path}`,
    nextConfig,
  });

  return response.headers;
}

describe('security headers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['/', '/wall', '/storybook', '/storybook/iframe.html', '/apiary'])(
    'sets them on %s',
    async (path) => {
      const headers = await getHeaders(path, 'production');

      expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
      expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
      expect(headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
      expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
      expect(headers.has('Content-Security-Policy-Report-Only')).toBe(true);
      expect(headers.has('Content-Security-Policy')).toBe(false);
    },
  );

  it.each(['/api', '/api/auth/me'])('leaves %s to helmet on the backend', async (path) => {
    const headers = await getHeaders(path, 'production');

    expect(headers.has('X-Content-Type-Options')).toBe(false);
    expect(headers.has('Content-Security-Policy-Report-Only')).toBe(false);
  });

  it('sends no HSTS outside production', async () => {
    const headers = await getHeaders('/', 'development');

    expect(headers.has('X-Content-Type-Options')).toBe(true);
    expect(headers.has('Strict-Transport-Security')).toBe(false);
  });
});
