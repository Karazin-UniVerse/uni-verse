import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { ROLE } from '@core/constants/roles';
import { clearUserSessionStorage, startSession } from '@uni-hub/services/api.session';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { createQueryClientWrapper, createTestQueryClient } from '@uni-hub/utils/test-utils';
import { useMySchedule } from './useMySchedule';

function signIn(userId: string): void {
  startSession({
    id: userId,
    email: `${userId}@karazin.ua`,
    name: userId,
    roles: [ROLE.INSTRUCTOR],
    isLinked: true,
  });
}

describe('useMySchedule', () => {
  const originalTimeZone = process.env.TZ;

  beforeEach(() => {
    vi.restoreAllMocks();
    clearUserSessionStorage();
  });

  afterEach(() => {
    clearUserSessionStorage();

    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  it('should scope cached schedule events per authenticated user and keep errors visible', async () => {
    const queryClient = createTestQueryClient();
    const wrapper = createQueryClientWrapper(queryClient);
    const getEventsSpy = vi.spyOn(timetableApi, 'getMyScheduleEvents');

    const unauthenticated = renderHook(() => useMySchedule(), { wrapper });

    expect(getEventsSpy).not.toHaveBeenCalled();
    expect(unauthenticated.result.current.events).toEqual([]);

    signIn('teacher-a');
    getEventsSpy.mockResolvedValueOnce({
      data: [
        {
          id: 'evt-a',
          disciplineTitle: 'Course A',
          date: '2026-11-12',
          pair: 1,
        },
      ],
    });

    const userA = renderHook(() => useMySchedule(), { wrapper });

    await waitFor(() => expect(userA.result.current.events).toHaveLength(1));
    expect(userA.result.current.events[0].title).toBe('Course A');
    expect(userA.result.current.events[0].type).toBe('other');

    signIn('teacher-b');
    getEventsSpy.mockRejectedValueOnce(new Error('Network error'));

    const userB = renderHook(() => useMySchedule(), { wrapper });

    await waitFor(() => expect(userB.result.current.isError).toBe(true));
    expect(userB.result.current.events).toEqual([]);
  });

  it('does not fetch when enabled is false and supports manual refetch', async () => {
    const queryClient = createTestQueryClient();
    const wrapper = createQueryClientWrapper(queryClient);

    signIn('teacher-a');

    const getEventsSpy = vi
      .spyOn(timetableApi, 'getMyScheduleEvents')
      .mockResolvedValueOnce({
        data: [
          {
            id: 'evt-1',
            disciplineTitle: 'Initial',
            teachingType: 'LECTURE',
            date: '2026-11-12',
            pair: 1,
          },
        ],
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: 'evt-2',
            disciplineTitle: 'Refetched',
            teachingType: 'SEMINAR',
            date: '2026-11-13',
            pair: 2,
          },
        ],
      });

    const disabledHook = renderHook(() => useMySchedule({ enabled: false }), { wrapper });

    expect(getEventsSpy).not.toHaveBeenCalled();
    expect(disabledHook.result.current.events).toEqual([]);

    const activeHook = renderHook(() => useMySchedule(), { wrapper });

    await waitFor(() => expect(activeHook.result.current.events).toHaveLength(1));
    expect(activeHook.result.current.events[0].title).toBe('Initial');

    await act(async () => {
      await activeHook.result.current.refetch();
    });

    await waitFor(() => expect(activeHook.result.current.events[0]?.title).toBe('Refetched'));
    expect(activeHook.result.current.events[0]?.type).toBe('seminar');
  });

  it('skips malformed events missing date or pair or having invalid slots', async () => {
    signIn('teacher-a');
    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValueOnce({
      data: [
        { id: 'missing-date', disciplineTitle: 'Broken 1', pair: 1 },
        { id: 'missing-pair', disciplineTitle: 'Broken 2', date: '2026-11-12' },
        { id: 'invalid-pair', disciplineTitle: 'Broken 3', date: '2026-11-12', pair: 99 },
        {
          id: 'valid',
          disciplineTitle: 'Valid Lecture',
          teachingType: 'LECTURE',
          date: '2026-11-12',
          pair: 1,
        },
      ],
    });

    const { result } = renderHook(() => useMySchedule(), {
      wrapper: createQueryClientWrapper(),
    });

    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.events[0].id).toBe('valid');
    expect(result.current.events[0].pairSpan).toBe(1);
  });

  it('skips cancelled events and events with invalid pairSpan while preserving valid pairSpan', async () => {
    signIn('teacher-a');
    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValueOnce({
      data: [
        {
          id: 'cancelled',
          disciplineTitle: 'Cancelled Class',
          teachingType: 'LECTURE',
          date: '2026-11-12',
          pair: 1,
          isCancelled: true,
        },
        {
          id: 'zero-span',
          disciplineTitle: 'Zero Span',
          teachingType: 'LECTURE',
          date: '2026-11-12',
          pair: 2,
          pairSpan: 0,
        },
        {
          id: 'negative-span',
          disciplineTitle: 'Negative Span',
          teachingType: 'LECTURE',
          date: '2026-11-12',
          pair: 2,
          pairSpan: -1,
        },
        {
          id: 'fractional-span',
          disciplineTitle: 'Fractional Span',
          teachingType: 'LECTURE',
          date: '2026-11-12',
          pair: 2,
          pairSpan: 1.5,
        },
        {
          id: 'double-exam',
          disciplineTitle: 'Algorithms Exam',
          teachingType: 'EXAM',
          date: '2026-11-12',
          pair: 1,
          pairSpan: 2,
        },
      ],
    });

    const { result } = renderHook(() => useMySchedule(), {
      wrapper: createQueryClientWrapper(),
    });

    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.events[0]).toMatchObject({
      id: 'double-exam',
      pairSpan: 2,
    });
  });

  it.each([
    {
      date: '2026-01-15',
      pairSpan: 1,
      expectedStart: '2026-01-15T06:30:00.000Z',
      expectedEnd: '2026-01-15T07:50:00.000Z',
    },
    {
      date: '2026-07-15',
      pairSpan: 1,
      expectedStart: '2026-07-15T05:30:00.000Z',
      expectedEnd: '2026-07-15T06:50:00.000Z',
    },
    {
      date: '2026-01-15',
      pairSpan: 2,
      expectedStart: '2026-01-15T06:30:00.000Z',
      expectedEnd: '2026-01-15T09:30:00.000Z',
    },
    {
      date: '2026-07-15',
      pairSpan: 2,
      expectedStart: '2026-07-15T05:30:00.000Z',
      expectedEnd: '2026-07-15T08:30:00.000Z',
    },
  ])(
    'should return Europe/Kyiv instants for $date spanning $pairSpan pairs in a Berlin browser',
    async ({ date, pairSpan, expectedStart, expectedEnd }) => {
      process.env.TZ = 'Europe/Berlin';
      signIn('teacher-a');
      vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValueOnce({
        data: [
          {
            id: 'evt-time-zone',
            disciplineTitle: 'Course in Kyiv',
            date,
            pair: 1,
            pairSpan,
          },
        ],
      });

      const { result } = renderHook(() => useMySchedule(), {
        wrapper: createQueryClientWrapper(),
      });

      await waitFor(() => expect(result.current.events).toHaveLength(1));
      expect(result.current.events[0].start.toISOString()).toBe(expectedStart);
      expect(result.current.events[0].end.toISOString()).toBe(expectedEnd);
    },
  );
});
