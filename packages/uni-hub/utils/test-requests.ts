import { expect, vi } from 'vitest';

type RequestFailure = {
  failure: string;
  respond: () => Promise<Response>;
};

export const REQUEST_FAILURES: RequestFailure[] = [
  {
    failure: 'a server error',
    respond: async () =>
      ({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({ message: 'Unavailable' }),
      }) as Response,
  },
  { failure: 'a timeout', respond: () => new Promise<Response>(() => undefined) },
  {
    failure: 'a failed connection',
    respond: () => Promise.reject(new Error('network down')),
  },
];

/** Counts how many times a failing request is sent, without waiting for the real retry delays. */
export async function countFailedAttempts(
  send: () => Promise<unknown>,
  respond: RequestFailure['respond'],
): Promise<number> {
  const fetchMock = vi.fn(respond);

  global.fetch = fetchMock;
  vi.useFakeTimers();

  try {
    const rejection = expect(send()).rejects.toThrow();

    await vi.runAllTimersAsync();
    await rejection;
  } finally {
    vi.useRealTimers();
  }

  return fetchMock.mock.calls.length;
}
