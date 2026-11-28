import { afterEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL_NEXT_PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL;

describe('API_BASE_URL', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('@uni-hub/utils/browser');

    if (ORIGINAL_NEXT_PUBLIC_API_URL === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = ORIGINAL_NEXT_PUBLIC_API_URL;
    }
  });

  it('uses the same-origin /api proxy in browser contexts even when NEXT_PUBLIC_API_URL is cross-origin', async () => {
    vi.resetModules();
    process.env.NEXT_PUBLIC_API_URL = 'https://universe-backend-1038900190823.europe-west3.run.app';
    vi.doMock('@uni-hub/utils/browser', () => ({ isBrowser: true }));

    const { API_BASE_URL } = await import('./api.storage');

    expect(API_BASE_URL).toBe('/api');
  });

  it('uses NEXT_PUBLIC_API_URL without trailing slashes on the server and falls back to localhost:3001', async () => {
    vi.resetModules();
    process.env.NEXT_PUBLIC_API_URL =
      'https://universe-backend-1038900190823.europe-west3.run.app/';
    vi.doMock('@uni-hub/utils/browser', () => ({ isBrowser: false }));

    const configuredModule = await import('./api.storage');

    expect(configuredModule.API_BASE_URL).toBe(
      'https://universe-backend-1038900190823.europe-west3.run.app',
    );

    vi.resetModules();
    delete process.env.NEXT_PUBLIC_API_URL;
    vi.doMock('@uni-hub/utils/browser', () => ({ isBrowser: false }));

    const fallbackModule = await import('./api.storage');

    expect(fallbackModule.API_BASE_URL).toBe('http://localhost:3001');
  });
});
