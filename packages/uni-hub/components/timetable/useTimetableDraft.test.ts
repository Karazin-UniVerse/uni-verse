import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdjustDraftSlotResponse,
  GenerateTimetableDraftResult,
  ScheduledEvent,
  TeacherSlotPreference,
  TimetableVersionResponse,
} from '@core/types/timetable';
import { createAppProvidersWrapper } from '@uni-hub/utils/test-utils';
import { useTimetableDraft } from './useTimetableDraft';

const { adjustDraftSlot, generateTimetableDraft, publishTimetableVersion } = vi.hoisted(() => ({
  adjustDraftSlot: vi.fn(),
  generateTimetableDraft: vi.fn(),
  publishTimetableVersion: vi.fn(),
}));

vi.mock('@uni-hub/services/api.timetable', () => ({
  timetableApi: { adjustDraftSlot, generateTimetableDraft, publishTimetableVersion },
}));

const NO_PREFERENCES: TeacherSlotPreference[] = [];

const draft: GenerateTimetableDraftResult = {
  generationId: 'generation-1',
  versionId: 'version-1',
  versionIds: ['version-1'],
  candidateSummaries: [],
  candidates: [
    { versionId: 'version-1', events: [], penaltyScore: 0 },
    { versionId: 'version-2', events: [], penaltyScore: 1 },
  ],
  diagnostics: { statesExplored: 2, timeMs: 10 },
};

describe('useTimetableDraft publication status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generateTimetableDraft.mockResolvedValue({ data: draft });
    publishTimetableVersion.mockImplementation(async (versionId: string) => {
      const version: TimetableVersionResponse = {
        id: versionId,
        curriculumPlanId: 'plan-1',
        status: 'PUBLISHED',
        versionNumber: versionId === 'version-1' ? 1 : 2,
        events: [],
      };

      return { data: version };
    });
  });

  it('should keep an unpublished candidate publishable after publishing another candidate', async () => {
    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(result.current.isPublished).toBe(true);

    act(() => {
      result.current.selectCandidate(1);
    });

    expect(result.current.isPublished).toBe(false);
  });

  it('keeps an archived candidate read-only after another version replaces it', async () => {
    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      await result.current.publish();
    });
    act(() => {
      result.current.selectCandidate(1);
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(publishTimetableVersion).toHaveBeenLastCalledWith('version-2');
    expect(result.current.isPublished).toBe(true);

    act(() => {
      result.current.selectCandidate(0);
    });

    expect(result.current.isPublished).toBe(false);
    expect(result.current.isArchived).toBe(true);
  });

  it('preserves already-published candidate state when publishing another candidate fails', async () => {
    const onError = vi.fn();

    publishTimetableVersion
      .mockResolvedValueOnce({
        data: {
          id: 'version-1',
          curriculumPlanId: 'plan-1',
          status: 'PUBLISHED',
          versionNumber: 1,
          events: [],
        },
      })
      .mockRejectedValueOnce(new Error('Publish conflict'));

    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError,
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(result.current.isPublished).toBe(true);

    act(() => {
      result.current.selectCandidate(1);
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(result.current.isPublished).toBe(false);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('Publish conflict'));

    act(() => {
      result.current.selectCandidate(0);
    });

    expect(result.current.isPublished).toBe(true);
  });

  it('keeps published state and draft when generate is aborted by saveWorkload returning false', async () => {
    const saveWorkload = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload,
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(result.current.isPublished).toBe(true);

    await act(async () => {
      await result.current.generate();
    });

    expect(generateTimetableDraft).toHaveBeenCalledTimes(1);
    expect(result.current.isPublished).toBe(true);
    expect(result.current.draftResult).toEqual(draft);
  });

  it('does not call publishTimetableVersion when there are no candidates and versionId is empty', async () => {
    generateTimetableDraft.mockResolvedValueOnce({
      data: {
        generationId: 'generation-empty',
        versionId: '',
        versionIds: [],
        candidateSummaries: [],
        candidates: [],
        diagnostics: { statesExplored: 0, timeMs: 1 },
      },
    });

    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      await result.current.publish();
    });

    expect(publishTimetableVersion).not.toHaveBeenCalled();
  });
});

describe('useTimetableDraft adjustment context', () => {
  const originalEvent: ScheduledEvent = {
    id: 'event-original',
    teachingAssignmentId: 'assignment-original',
    disciplineTitle: 'Algorithms',
    teachingType: 'LECTURE',
    groupIds: ['group-1'],
    date: '2026-09-07',
    pair: 1,
  };
  const originalDraft: GenerateTimetableDraftResult = {
    generationId: 'generation-1',
    versionId: 'version-original',
    versionIds: ['version-original'],
    candidateSummaries: [],
    candidates: [{ versionId: 'version-original', events: [originalEvent], penaltyScore: 0 }],
    diagnostics: { statesExplored: 1, timeMs: 10 },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    generateTimetableDraft.mockResolvedValue({ data: originalDraft });
  });

  const renderDraft = (): ReturnType<
    typeof renderHook<ReturnType<typeof useTimetableDraft>, void>
  > =>
    renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
          slotPreferences: NO_PREFERENCES,
        }),
      { wrapper: createAppProvidersWrapper() },
    );

  it('keeps the current draft when regenerating fails', async () => {
    const { result } = renderDraft();

    await act(async () => {
      await result.current.generate();
    });
    generateTimetableDraft.mockRejectedValueOnce(new Error('Solver timeout'));
    await act(async () => {
      await result.current.generate();
    });

    expect(result.current.draftResult?.versionId).toBe(originalDraft.versionId);
  });

  it('clears the previous adjustment error when the target changes', async () => {
    adjustDraftSlot.mockRejectedValueOnce(new Error('Slot taken'));
    const { result } = renderDraft();

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(originalEvent, 1);
      result.current.changeTargetPair('2');
    });
    await act(async () => {
      await result.current.adjustSlot();
    });

    expect(result.current.adjustmentError).not.toBeNull();

    act(() => result.current.changeTargetWeekday('2'));

    expect(result.current.adjustmentError).toBeNull();
  });

  it('does not allow moving a class until the slot preferences have loaded', async () => {
    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    expect(result.current.canAdjust).toBe(false);
  });

  it('should close the adjustment dialog when resetting the draft', async () => {
    const { result } = renderDraft();

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(originalEvent, 1);
    });

    expect(result.current.adjustingEvent).toEqual(originalEvent);

    act(() => {
      result.current.reset();
    });

    expect(result.current.adjustingEvent).toBeNull();
    expect(result.current.draftResult).toBeNull();
  });

  it('should preserve a fresh draft when an adjustment of the reset version resolves late', async () => {
    let resolveAdjustment!: (response: { data: AdjustDraftSlotResponse }) => void;
    const pendingAdjustment = new Promise<{ data: AdjustDraftSlotResponse }>((resolve) => {
      resolveAdjustment = resolve;
    });
    const freshEvent: ScheduledEvent = {
      ...originalEvent,
      id: 'event-fresh',
      teachingAssignmentId: 'assignment-fresh',
      disciplineTitle: 'Databases',
    };
    const freshDraft: GenerateTimetableDraftResult = {
      generationId: 'generation-1',
      versionId: 'version-fresh',
      versionIds: ['version-fresh'],
      candidateSummaries: [],
      candidates: [{ versionId: 'version-fresh', events: [freshEvent], penaltyScore: 7 }],
      diagnostics: { statesExplored: 2, timeMs: 20 },
    };
    const { result } = renderDraft();

    adjustDraftSlot.mockReturnValueOnce(pendingAdjustment);

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(originalEvent, 1);
      result.current.changeTargetPair('2');
    });

    let adjustment!: Promise<void>;

    await act(async () => {
      adjustment = result.current.adjustSlot();
    });

    expect(adjustDraftSlot).toHaveBeenCalledWith('version-original', {
      teachingAssignmentId: 'assignment-original',
      fromWeekday: 1,
      fromPair: 1,
      toWeekday: 1,
      toPair: 2,
    });

    act(() => {
      result.current.reset();
    });
    generateTimetableDraft.mockResolvedValueOnce({ data: freshDraft });

    await act(async () => {
      await result.current.generate();
    });
    await act(async () => {
      resolveAdjustment({
        data: {
          id: 'version-original',
          status: 'DRAFT',
          events: [{ ...originalEvent, pair: 2 }],
          penaltyScore: 3,
        },
      });
      await adjustment;
    });

    expect(result.current.draftResult?.versionId).toBe('version-fresh');
    expect(result.current.draftResult?.candidates[0]).toEqual({
      versionId: 'version-fresh',
      events: [freshEvent],
      penaltyScore: 7,
    });
    expect(result.current.isAdjusting).toBe(false);
  });

  it('recomputes preference violations after moving a class', async () => {
    const teacherEvent = { ...originalEvent, teacherId: 'teacher-1' };

    generateTimetableDraft.mockResolvedValueOnce({
      data: {
        ...originalDraft,
        candidates: [
          {
            versionId: 'version-original',
            events: [teacherEvent],
            penaltyScore: 0,
            preferenceViolations: [],
          },
        ],
      },
    });
    adjustDraftSlot.mockResolvedValueOnce({
      data: {
        id: 'version-original',
        status: 'DRAFT',
        events: [{ ...teacherEvent, pair: 2 }],
        penaltyScore: 0,
      },
    });

    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
          slotPreferences: [
            {
              teacherId: 'teacher-1',
              semesterCalendarId: 'calendar-1',
              weekday: 1,
              pair: 2,
              preference: 'UNDESIRABLE',
            },
          ],
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(teacherEvent, 1);
      result.current.changeTargetPair('2');
    });
    await act(async () => {
      await result.current.adjustSlot();
    });

    expect(result.current.draftResult?.candidates[0]?.preferenceViolations).toEqual([
      { teacherId: 'teacher-1', date: '2026-09-07', pair: 2, eventId: 'event-original' },
    ]);
  });

  it('flags a conflict when moving the earlier of two weekly lectures past a practice', async () => {
    const practiceTue: ScheduledEvent = {
      ...originalEvent,
      id: 'practice-tue',
      teachingAssignmentId: 'assignment-practice',
      teachingType: 'PRACTICAL',
      date: '2026-09-08',
      pair: 1,
    };
    const lectureWed: ScheduledEvent = {
      ...originalEvent,
      id: 'lecture-wed',
      date: '2026-09-09',
      pair: 1,
    };

    generateTimetableDraft.mockResolvedValueOnce({
      data: {
        ...originalDraft,
        candidates: [
          {
            versionId: 'version-original',
            events: [originalEvent, practiceTue, lectureWed],
            penaltyScore: 0,
          },
        ],
      },
    });

    const { result } = renderDraft();

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(originalEvent, 1);
      result.current.changeTargetWeekday('4');
    });

    expect(result.current.adjustmentConflict).toBe(true);
  });

  it('flags a conflict when an adjusted occurrence lands on an excluded calendar date', async () => {
    const { result } = renderHook(
      () =>
        useTimetableDraft({
          planId: 'plan-1',
          canGenerate: true,
          semesterStartDate: '2026-09-07',
          excludedDates: ['2026-09-08'],
          compactSaturdays: false,
          saveWorkload: async (): Promise<void> => {},
          onError: vi.fn(),
          onGenerated: vi.fn(),
        }),
      { wrapper: createAppProvidersWrapper() },
    );

    await act(async () => {
      await result.current.generate();
    });
    act(() => {
      result.current.startAdjust(originalEvent, 1);
      result.current.changeTargetWeekday('2');
    });

    expect(result.current.adjustmentConflict).toBe(true);
  });
});
