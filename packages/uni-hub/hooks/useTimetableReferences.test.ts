import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { createQueryClientWrapper, createTestQueryClient } from '@uni-hub/utils/test-utils';
import { useTimetableReferences } from './useTimetableReferences';

describe('useTimetableReferences', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads plans, teachers and streams', async () => {
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({
      data: [
        {
          id: 'plan-1',
          faculty: 'F',
          title: 'CS',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: null,
          isDraft: false,
        },
      ],
    });
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({
      data: [{ id: 't-1', name: 'Prof' }],
    });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({
      data: [{ id: 's-1', name: 'Stream' }],
    });

    const { result } = renderHook(() => useTimetableReferences(), {
      wrapper: createQueryClientWrapper(),
    });

    await waitFor(() => expect(result.current.plans).toHaveLength(1));
    expect(result.current.teachers).toEqual([{ id: 't-1', name: 'Prof' }]);
    expect(result.current.streams).toEqual([{ id: 's-1', name: 'Stream' }]);
    expect(result.current.isError).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });

  it('surfaces errors without swallowing them and supports refetching', async () => {
    const listPlans = vi
      .spyOn(timetableApi, 'listCurriculumPlans')
      .mockRejectedValueOnce(new Error('403'))
      .mockResolvedValueOnce({
        data: [
          {
            id: 'plan-1',
            faculty: 'CS',
            title: 'Recovered',
            academicYear: '2026/2027',
            semester: 1,
            studySemester: null,
            isDraft: false,
          },
        ],
      });

    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({
      data: [{ id: 't-1', name: 'Prof' }],
    });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({ data: [] });

    const { result } = renderHook(() => useTimetableReferences(), {
      wrapper: createQueryClientWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.teachers).toEqual([{ id: 't-1', name: 'Prof' }]);
    expect(result.current.plans).toEqual([]);

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(result.current.plans).toHaveLength(1);
    expect(result.current.plans[0]?.title).toBe('Recovered');
    expect(listPlans).toHaveBeenCalledTimes(2);
  });

  it('puts a newly created plan first in cache without refetching', async () => {
    const queryClient = createTestQueryClient();
    const listPlans = vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({ data: [] });

    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({ data: [] });

    const { result } = renderHook(() => useTimetableReferences(), {
      wrapper: createQueryClientWrapper(queryClient),
    });

    await waitFor(() => expect(listPlans).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.addPlan({
        id: 'plan-new',
        faculty: 'CS',
        title: 'New',
        academicYear: '2026/2027',
        semester: 2,
        studySemester: null,
        isDraft: true,
      });
    });

    await waitFor(() => expect(result.current.plans.map((plan) => plan.id)).toEqual(['plan-new']));
    expect(listPlans).toHaveBeenCalledTimes(1);
  });

  it('keeps isError false when cached data exists and a background refetch fails', async () => {
    const queryClient = createTestQueryClient();

    vi.spyOn(timetableApi, 'listCurriculumPlans')
      .mockResolvedValueOnce({
        data: [
          {
            id: 'plan-1',
            faculty: 'CS',
            title: 'Cached Plan',
            academicYear: '2026/2027',
            semester: 1,
            studySemester: null,
            isDraft: false,
          },
        ],
      })
      .mockRejectedValueOnce(new Error('500'));
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({ data: [] });

    const { result } = renderHook(() => useTimetableReferences(), {
      wrapper: createQueryClientWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.plans).toHaveLength(1));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.isError).toBe(false);
    expect(result.current.plans[0]?.title).toBe('Cached Plan');
  });
});
