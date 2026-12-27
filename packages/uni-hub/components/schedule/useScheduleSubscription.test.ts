import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { createAppProvidersWrapper } from '@uni-hub/utils/test-utils';
import { useScheduleSubscription } from './useScheduleSubscription';

const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@una', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@una')>();

  return {
    ...actual,
    useToast: () => mockToast,
  };
});

describe('useScheduleSubscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('universe-lang', 'en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('sets an error and toast when createSubscriptionToken returns an empty token', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValueOnce({
      data: { id: 'sub-1', userId: 'user-1', token: '' },
    });

    const { result } = renderHook(() => useScheduleSubscription(), {
      wrapper: createAppProvidersWrapper(),
    });

    await act(async () => {
      result.current.openSubscribe();
    });

    await waitFor(() => expect(result.current.isLoadingToken).toBe(false));
    expect(result.current.feedUrl).toBe('');
    expect(result.current.hasExistingToken).toBe(false);
    expect(result.current.error).toBe('Failed to create subscription feed URL');
    expect(mockToast.error).toHaveBeenCalledWith('Failed to create subscription feed URL');
  });

  it('marks hasExistingToken without error when createSubscriptionToken returns null token', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValueOnce({
      data: { id: 'sub-1', userId: 'user-1', token: null },
    });

    const { result } = renderHook(() => useScheduleSubscription(), {
      wrapper: createAppProvidersWrapper(),
    });

    await act(async () => {
      result.current.openSubscribe();
    });

    await waitFor(() => expect(result.current.isLoadingToken).toBe(false));
    expect(result.current.hasExistingToken).toBe(true);
    expect(result.current.error).toBeNull();
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it('sets an error and toast when rotateSubscriptionToken returns a null or empty token', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValueOnce({
      data: { id: 'sub-1', userId: 'user-1', token: null },
    });
    vi.spyOn(timetableApi, 'rotateSubscriptionToken').mockResolvedValueOnce({
      data: { id: 'sub-2', userId: 'user-1', token: null },
    });

    const { result } = renderHook(() => useScheduleSubscription(), {
      wrapper: createAppProvidersWrapper(),
    });

    await act(async () => {
      result.current.openSubscribe();
    });
    await waitFor(() => expect(result.current.hasExistingToken).toBe(true));

    await act(async () => {
      result.current.rotateFeedUrl();
    });

    await waitFor(() => expect(result.current.isRotatingToken).toBe(false));
    expect(result.current.error).toBe('Could not generate a new calendar link');
    expect(mockToast.error).toHaveBeenCalledWith('Could not generate a new calendar link');
  });

  it('suppresses toast.error when unmounted while a token request is in flight', async () => {
    let rejectRequest: ((reason?: unknown) => void) | undefined;

    const createSpy = vi.spyOn(timetableApi, 'createSubscriptionToken').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectRequest = reject;
        }),
    );

    const { result, unmount } = renderHook(() => useScheduleSubscription(), {
      wrapper: createAppProvidersWrapper(),
    });

    act(() => {
      result.current.openSubscribe();
    });

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));

    unmount();

    await act(async () => {
      rejectRequest?.(new Error('Network error'));
    });

    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it('keeps closeSubscribe stable across mutation state transitions', async () => {
    let resolveRequest:
      ((value: { data: { id: string; userId: string; token: string | null } }) => void) | undefined;

    const createSpy = vi.spyOn(timetableApi, 'createSubscriptionToken').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const { result } = renderHook(() => useScheduleSubscription(), {
      wrapper: createAppProvidersWrapper(),
    });
    const initialCloseSubscribe = result.current.closeSubscribe;

    act(() => {
      result.current.openSubscribe();
    });

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isLoadingToken).toBe(true));
    expect(result.current.closeSubscribe).toBe(initialCloseSubscribe);

    await act(async () => {
      resolveRequest?.({ data: { id: 'sub-1', userId: 'user-1', token: 'token-123' } });
    });

    await waitFor(() => expect(result.current.isLoadingToken).toBe(false));
    expect(result.current.closeSubscribe).toBe(initialCloseSubscribe);
  });
});
