import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { TeachingAssignmentResponse } from '@core/types/timetable';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { createAppProvidersWrapper } from '@uni-hub/utils/test-utils';
import { useWorkloadEditor } from './useWorkloadEditor';

const savedAssignment: TeachingAssignmentResponse = {
  id: 'assignment-created',
  curriculumPlanId: 'plan-1',
  disciplineTitle: 'Algorithms',
  teachingType: 'LECTURE',
  academicHours: 48,
  teacherId: null,
  groupId: 'group-1',
  subgroupId: null,
  streamId: null,
  meetingUrl: null,
  isSaturdayOnly: false,
  hasLateSlotAuthorization: false,
};

const serverRows: TeachingAssignmentResponse[] = [
  { ...savedAssignment, id: 'assignment-1', academicHours: 32 },
  { ...savedAssignment, id: 'assignment-2', disciplineTitle: 'Databases', academicHours: 32 },
];

describe('useWorkloadEditor', () => {
  beforeEach(() => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('should replace demo rows with an empty workload when the plan has no assignments', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({ data: [] });

    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toEqual([]));

    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.isLoadFailed).toBe(false);
  });

  it('should not create a saved row again after a later row fails to save', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [{ id: 'group-1', code: 'КС11' }],
    });
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({ data: [] });
    const createAssignment = vi
      .spyOn(timetableApi, 'createTeachingAssignment')
      .mockResolvedValueOnce({ data: savedAssignment })
      .mockRejectedValueOnce(new Error('Create unavailable (HTTP 409)'))
      .mockResolvedValue({ data: { ...savedAssignment, id: 'assignment-2' } });
    const onError = vi.fn();
    const { result } = renderHook(
      () => useWorkloadEditor({ planId: 'plan-1', streams: [], onError, onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.canAddRow).toBe(true));
    act(() => {
      result.current.addRow('Algorithms');
      result.current.addRow('Databases');
    });

    await act(async () => {
      await result.current.save();
    });

    expect(result.current.workload[0]).toMatchObject({ id: 'assignment-created' });
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.isSaving).toBe(false);
    expect(onError).toHaveBeenLastCalledWith(
      'Не вдалося зберегти «Databases» (Create unavailable)',
    );

    await act(async () => {
      await result.current.save();
    });

    expect(createAssignment.mock.calls.map(([payload]) => payload.disciplineTitle)).toEqual([
      'Algorithms',
      'Databases',
      'Databases',
    ]);
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('does not allow adding rows after the assignments failed to load', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [{ id: 'group-1', code: 'КС11' }],
    });
    vi.spyOn(timetableApi, 'listTeachingAssignments')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: serverRows });
    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.isLoadFailed).toBe(true));
    await waitFor(() => expect(result.current.academicGroups).toHaveLength(1));
    expect(result.current.canAddRow).toBe(false);

    await act(() => result.current.refetch());

    await waitFor(() => expect(result.current.canAddRow).toBe(true));
    expect(result.current.workload).toHaveLength(2);
  });

  it('keeps the saved rows on screen until a refetch succeeds', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments')
      .mockResolvedValueOnce({ data: [serverRows[0]] })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: [{ ...serverRows[0], academicHours: 64 }] });
    vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValue({ data: savedAssignment });
    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(1));
    act(() => result.current.updateRow('assignment-1', 'academicHours', 48));
    await act(() => result.current.save());

    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.isLoadFailed).toBe(true);
    expect(result.current.workload[0].academicHours).toBe(48);

    await act(() => result.current.refetch());

    await waitFor(() => expect(result.current.workload[0].academicHours).toBe(64));
  });

  it('should clear a previous load failure after switching plans and successfully returning', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments')
      .mockRejectedValueOnce(new Error('Plan unavailable'))
      .mockResolvedValueOnce({
        data: [{ ...savedAssignment, id: 'assignment-other', curriculumPlanId: 'plan-2' }],
      })
      .mockResolvedValueOnce({ data: [savedAssignment] });

    const { result, rerender } = renderHook(
      ({ planId }) =>
        useWorkloadEditor({ planId, streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { initialProps: { planId: 'plan-1' }, wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.isLoadFailed).toBe(true));

    rerender({ planId: 'plan-2' });

    await waitFor(() =>
      expect(result.current.workload).toEqual([
        expect.objectContaining({ id: 'assignment-other' }),
      ]),
    );

    expect(result.current.isLoadFailed).toBe(false);

    rerender({ planId: 'plan-1' });

    await waitFor(() =>
      expect(result.current.workload).toEqual([
        expect.objectContaining({ id: 'assignment-created' }),
      ]),
    );

    expect(result.current.isLoadFailed).toBe(false);
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('shows the loaded rows again after clear() on switching A -> B -> A', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockImplementation(async (planId) => ({
      data: [{ ...savedAssignment, id: `assignment-${planId}`, curriculumPlanId: planId }],
    }));

    const { result, rerender } = renderHook(
      ({ planId }) =>
        useWorkloadEditor({ planId, streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { initialProps: { planId: 'plan-1' }, wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(1));

    act(() => result.current.clear());
    rerender({ planId: 'plan-2' });
    await waitFor(() => expect(result.current.workload[0]?.id).toBe('assignment-plan-2'));

    rerender({ planId: 'plan-1' });

    expect(result.current.workload).toEqual([expect.objectContaining({ id: 'assignment-plan-1' })]);
  });

  it('does not allow adding rows until the assignments have loaded', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [{ id: 'group-1', code: 'КС11' }],
    });
    let resolveAssignments: (value: { data: TeachingAssignmentResponse[] }) => void = () => {};

    vi.spyOn(timetableApi, 'listTeachingAssignments').mockReturnValue(
      new Promise((resolve) => {
        resolveAssignments = resolve;
      }),
    );

    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.academicGroups).toHaveLength(1));
    expect(result.current.canAddRow).toBe(false);

    resolveAssignments({ data: [savedAssignment] });

    await waitFor(() => expect(result.current.canAddRow).toBe(true));
  });

  it('should retry only the failed update after an earlier row was saved successfully', async () => {
    const updateAssignment = vi
      .spyOn(timetableApi, 'updateTeachingAssignment')
      .mockResolvedValueOnce({ data: { ...savedAssignment, id: 'assignment-1' } })
      .mockRejectedValueOnce(new Error('Update unavailable'))
      .mockResolvedValue({ data: { ...savedAssignment, id: 'assignment-2' } });

    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({ data: serverRows });

    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(2));

    act(() => {
      result.current.updateRow('assignment-1', 'academicHours', 48);
      result.current.updateRow('assignment-2', 'academicHours', 64);
    });

    await act(async () => {
      await result.current.save();
    });

    expect(result.current.hasUnsavedChanges).toBe(true);

    await act(async () => {
      await result.current.save();
    });

    expect(updateAssignment.mock.calls.map(([id]) => id)).toEqual([
      'assignment-1',
      'assignment-2',
      'assignment-2',
    ]);
    expect(updateAssignment).toHaveBeenLastCalledWith(
      'assignment-2',
      expect.objectContaining({ academicHours: 64, curriculumPlanId: 'plan-1' }),
    );
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it('aborts saving and reports validation error when dirty rows have invalid hours or empty title', async () => {
    const updateAssignment = vi.spyOn(timetableApi, 'updateTeachingAssignment');

    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({ data: [serverRows[0]] });

    const onError = vi.fn();
    const { result } = renderHook(
      () => useWorkloadEditor({ planId: 'plan-1', streams: [], onError, onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(1));

    act(() => {
      result.current.updateRow('assignment-1', 'academicHours', 31);
    });

    let saved = true;

    await act(async () => {
      saved = await result.current.persist();
    });

    expect(saved).toBe(false);
    expect(updateAssignment).not.toHaveBeenCalled();
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('парну кількість годин'));
  });

  it('resets draft rows after a clean save so subsequent refetches update workload', async () => {
    const initialServerRow: TeachingAssignmentResponse = {
      ...savedAssignment,
      id: 'assignment-1',
      academicHours: 32,
    };
    const updatedServerRow: TeachingAssignmentResponse = {
      ...initialServerRow,
      academicHours: 48,
    };
    const externalServerRow: TeachingAssignmentResponse = {
      ...initialServerRow,
      disciplineTitle: 'Algorithms (Synced)',
      academicHours: 64,
    };

    vi.spyOn(timetableApi, 'listTeachingAssignments')
      .mockResolvedValueOnce({ data: [initialServerRow] })
      .mockResolvedValueOnce({ data: [updatedServerRow] })
      .mockResolvedValueOnce({ data: [externalServerRow] });
    vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValueOnce({
      data: updatedServerRow,
    });

    const { result } = renderHook(
      () =>
        useWorkloadEditor({ planId: 'plan-1', streams: [], onError: vi.fn(), onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(1));

    act(() => {
      result.current.updateRow('assignment-1', 'academicHours', 48);
    });

    await act(async () => {
      await result.current.save();
    });

    await waitFor(() => expect(result.current.workload[0]?.academicHours).toBe(48));

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() =>
      expect(result.current.workload[0]).toMatchObject({
        disciplineTitle: 'Algorithms (Synced)',
        academicHours: 64,
      }),
    );
  });

  it('invalidates the assignments cache after a partial save failure', async () => {
    const firstServerRow: TeachingAssignmentResponse = {
      ...savedAssignment,
      id: 'assignment-1',
      academicHours: 32,
    };
    const secondServerRow: TeachingAssignmentResponse = {
      ...savedAssignment,
      id: 'assignment-2',
      disciplineTitle: 'Databases',
      academicHours: 32,
    };
    const listSpy = vi
      .spyOn(timetableApi, 'listTeachingAssignments')
      .mockResolvedValueOnce({ data: [firstServerRow, secondServerRow] })
      .mockResolvedValueOnce({
        data: [{ ...firstServerRow, academicHours: 48 }, secondServerRow],
      });

    vi.spyOn(timetableApi, 'updateTeachingAssignment')
      .mockResolvedValueOnce({ data: { ...firstServerRow, academicHours: 48 } })
      .mockRejectedValueOnce(new Error('Second row failed'));

    const onError = vi.fn();
    const { result } = renderHook(
      () => useWorkloadEditor({ planId: 'plan-1', streams: [], onError, onSaved: vi.fn() }),
      { wrapper: createAppProvidersWrapper() },
    );

    await waitFor(() => expect(result.current.workload).toHaveLength(2));

    act(() => {
      result.current.updateRow('assignment-1', 'academicHours', 48);
      result.current.updateRow('assignment-2', 'academicHours', 64);
    });

    await act(async () => {
      await result.current.save();
    });

    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('Second row failed'));
  });
});
