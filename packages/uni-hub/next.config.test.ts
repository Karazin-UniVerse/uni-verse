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

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://moodle.universemvp.tech",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "frame-src 'self' https://accounts.google.com/gsi/",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

describe('security headers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['/', '/wall', '/storybook', '/storybook/iframe.html', '/apiary'])(
    'should set them on %s',
    async (path) => {
      const headers = await getHeaders(path, 'production');

      expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
      expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
      expect(headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
      expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
      expect(headers.get('Content-Security-Policy-Report-Only')).toBe(PRODUCTION_CSP);
      expect(headers.has('Content-Security-Policy')).toBe(false);
    },
  );

  it.each(['/api', '/api/auth/me'])('should leave %s to helmet on the backend', async (path) => {
    const headers = await getHeaders(path, 'production');

    expect(headers.has('X-Content-Type-Options')).toBe(false);
    expect(headers.has('Content-Security-Policy-Report-Only')).toBe(false);
  });

  it("should allow 'unsafe-eval' in development", async () => {
    const headers = await getHeaders('/', 'development');

    expect(headers.get('Content-Security-Policy-Report-Only')).toContain("'unsafe-eval'");
  });

  it('should send no HSTS outside production', async () => {
    const headers = await getHeaders('/', 'development');

    expect(headers.has('X-Content-Type-Options')).toBe(true);
    expect(headers.has('Strict-Transport-Security')).toBe(false);
  });
});
