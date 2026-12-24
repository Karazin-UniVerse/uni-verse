import { useCallback, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@una';
import {
  DEFAULT_TIMEOUT_MS,
  FIRST_PAIR,
  MAX_SOLVER_CANDIDATES,
  TIMETABLE_WEEKDAY,
} from '@core/constants/timetable';
import type {
  AdjustDraftSlotRequest,
  GenerateTimetableDraftResult,
  TeacherSlotPreference,
} from '@core/types/timetable';
import { buildPreferenceMap, getPreferenceViolations } from '@core/utils/timetable/solver';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { invalidateMySchedule } from '@uni-hub/queries/timetable/cache';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { getWeekdayNames } from '@uni-hub/utils/timetable';
import {
  describeAdjustError,
  describeGenerationError,
  describePublishError,
  getEventWeekday,
  hasAdjustmentConflict,
  PREVIEW_DAYS,
} from './helpers';
import type { PreviewEvent } from './SchedulePreview.types';

type UseTimetableDraftParams = {
  planId: string;
  canGenerate: boolean;
  semesterStartDate: string | undefined;
  compactSaturdays: boolean;
  saveWorkload: () => Promise<boolean | void>;
  onError: (message: string | null) => void;
  onGenerated: () => void;
  excludedDates?: string[];
  slotPreferences?: TeacherSlotPreference[];
};

type AdjustingState = {
  event: PreviewEvent;
  versionId: string;
};

type AdjustSlotVariables = {
  versionId: string;
  payload: AdjustDraftSlotRequest;
};

export type TimetableDraftController = {
  draftResult: GenerateTimetableDraftResult | null;
  selectedCandidateIndex: number;
  isGenerating: boolean;
  isPublishing: boolean;
  isPublished: boolean;
  isArchived: boolean;
  adjustingEvent: PreviewEvent | null;
  targetWeekday: string;
  targetPair: string;
  adjustmentError: string | null;
  isAdjusting: boolean;
  canAdjust: boolean;
  adjustmentConflict: boolean;
  weekdayOptions: Array<{ value: string; label: string }>;
  executionTimeMs: number;
  scheduledEventsCount: number;
  generate: () => Promise<void>;
  /** Resolves to whether the version went live. */
  publish: () => Promise<boolean>;
  startAdjust: (event: PreviewEvent, weekday: number) => void;
  adjustSlot: () => Promise<void>;
  closeAdjust: () => void;
  selectCandidate: (index: number) => void;
  changeTargetWeekday: (weekday: string) => void;
  changeTargetPair: (pair: string) => void;
  reset: () => void;
};

/** Generating, choosing, adjusting and publishing the draft timetables of one plan. */
export function useTimetableDraft({
  planId,
  canGenerate,
  semesterStartDate,
  compactSaturdays,
  saveWorkload,
  onError,
  onGenerated,
  excludedDates,
  slotPreferences,
}: UseTimetableDraftParams): TimetableDraftController {
  const { formatMessage, localeTag } = useLanguage();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draftResult, setDraftResult] = useState<GenerateTimetableDraftResult | null>(null);
  const [selectedCandidateIndex, setSelectedCandidateIndex] = useState(0);
  // Every version published in this session: publishing another archives it, so it stays read-only.
  const [publishedVersionIds, setPublishedVersionIds] = useState<string[]>([]);
  const [adjustingState, setAdjustingState] = useState<AdjustingState | null>(null);
  const [targetWeekday, setTargetWeekday] = useState(String(TIMETABLE_WEEKDAY.MONDAY));
  const [targetPair, setTargetPair] = useState(String(FIRST_PAIR));
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  const [activeAdjustToken, setActiveAdjustToken] = useState<number | null>(null);
  const adjustTokenRef = useRef(0);

  const selectedCandidate = draftResult?.candidates[selectedCandidateIndex];

  const generateMutation = useMutation({
    mutationFn: async () => {
      const saved = await saveWorkload();

      if (saved === false) {
        return null;
      }

      const response = await timetableApi.generateTimetableDraft(planId, {
        maxCandidates: MAX_SOLVER_CANDIDATES,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        compactSaturdays,
      });

      return response.data;
    },
  });

  const publishMutation = useMutation({
    mutationFn: async (targetVersionId: string) => {
      await timetableApi.publishTimetableVersion(targetVersionId);

      return targetVersionId;
    },
    onSuccess: async (targetVersionId) => {
      setPublishedVersionIds((ids) => [...ids, targetVersionId]);
      await invalidateMySchedule(queryClient);
    },
  });

  const adjustMutation = useMutation({
    mutationFn: async ({ versionId, payload }: AdjustSlotVariables) =>
      (await timetableApi.adjustDraftSlot(versionId, payload)).data,
  });

  const { mutateAsync: runGenerate, isPending: isGenerating } = generateMutation;
  const { mutateAsync: runPublish, isPending: isPublishing } = publishMutation;
  const { mutateAsync: runAdjust } = adjustMutation;

  const generate = useCallback(async (): Promise<void> => {
    if (isGenerating) {
      return;
    }

    if (!canGenerate) {
      onError(formatMessage('timetable.calendarError'));

      return;
    }

    onError(null);

    try {
      const result = await runGenerate();

      if (!result) {
        return;
      }

      setPublishedVersionIds([]);
      setDraftResult(result);
      setSelectedCandidateIndex(0);
      onGenerated();
    } catch (error) {
      onError(describeGenerationError(error, formatMessage));
    }
  }, [canGenerate, formatMessage, onError, onGenerated, runGenerate, isGenerating]);

  const publish = useCallback(async (): Promise<boolean> => {
    if (!draftResult || isPublishing) {
      return false;
    }

    const targetVersionId =
      draftResult.candidates[selectedCandidateIndex]?.versionId || draftResult.versionId;

    if (!targetVersionId) {
      return false;
    }

    onError(null);

    try {
      await runPublish(targetVersionId);
      toast.success(formatMessage('timetable.publishedSuccess'));

      return true;
    } catch (error) {
      onError(describePublishError(error, formatMessage));

      return false;
    }
  }, [
    draftResult,
    formatMessage,
    isPublishing,
    onError,
    runPublish,
    selectedCandidateIndex,
    toast,
  ]);

  const weekdayOptions = useMemo(() => {
    const names = getWeekdayNames(localeTag, 'long', PREVIEW_DAYS.length);

    return PREVIEW_DAYS.map((day, index) => ({
      value: String(day),
      label: names[index] ?? String(day),
    }));
  }, [localeTag]);

  const adjustingEvent = adjustingState?.event ?? null;

  const adjustmentConflict = useMemo(
    () =>
      hasAdjustmentConflict({
        adjustingEvent,
        events: selectedCandidate?.events,
        semesterStartDate,
        excludedDates,
        targetWeekday: Number(targetWeekday),
        targetPair: Number(targetPair),
      }),
    [
      adjustingEvent,
      excludedDates,
      selectedCandidate,
      semesterStartDate,
      targetPair,
      targetWeekday,
    ],
  );

  const startAdjust = useCallback(
    (event: PreviewEvent, weekday: number): void => {
      const versionId = selectedCandidate?.versionId ?? draftResult?.versionId ?? '';

      adjustTokenRef.current += 1;
      setActiveAdjustToken(null);
      setAdjustingState({ event, versionId });
      setTargetWeekday(String(weekday));
      setTargetPair(String(event.pair));
      setAdjustmentError(null);
    },
    [draftResult?.versionId, selectedCandidate?.versionId],
  );

  const isAdjusting = activeAdjustToken !== null;

  const adjustSlot = useCallback(async (): Promise<void> => {
    if (isAdjusting || !draftResult || !adjustingState || adjustmentConflict || !slotPreferences) {
      return;
    }

    const fromWeekday = getEventWeekday(adjustingState.event);

    if (fromWeekday === null) {
      return;
    }

    const candidateIndex = selectedCandidateIndex;
    const versionId =
      adjustingState.versionId || selectedCandidate?.versionId || draftResult.versionId;
    const requestToken = adjustTokenRef.current + 1;

    adjustTokenRef.current = requestToken;
    setActiveAdjustToken(requestToken);
    setAdjustmentError(null);

    try {
      const response = await runAdjust({
        versionId,
        payload: {
          teachingAssignmentId: adjustingState.event.teachingAssignmentId,
          fromWeekday,
          fromPair: adjustingState.event.pair,
          toWeekday: Number(targetWeekday),
          toPair: Number(targetPair),
        },
      });

      if (adjustTokenRef.current !== requestToken) {
        return;
      }

      setDraftResult(
        (previous) =>
          previous && {
            ...previous,
            candidates: previous.candidates.map((candidate, index) =>
              index === candidateIndex && (candidate.versionId ?? previous.versionId) === versionId
                ? {
                    ...candidate,
                    events: response.events,
                    penaltyScore: response.penaltyScore,
                    ...(candidate.preferenceViolations && {
                      preferenceViolations: getPreferenceViolations(
                        response.events,
                        buildPreferenceMap(slotPreferences),
                      ),
                    }),
                  }
                : candidate,
            ),
          },
      );
      setAdjustingState(null);
    } catch (error) {
      if (adjustTokenRef.current === requestToken) {
        setAdjustmentError(describeAdjustError(error, formatMessage));
      }
    } finally {
      if (adjustTokenRef.current === requestToken) {
        setActiveAdjustToken(null);
      }
    }
  }, [
    adjustingState,
    adjustmentConflict,
    draftResult,
    formatMessage,
    isAdjusting,
    runAdjust,
    selectedCandidate?.versionId,
    selectedCandidateIndex,
    slotPreferences,
    targetPair,
    targetWeekday,
  ]);

  const closeAdjust = useCallback((): void => {
    adjustTokenRef.current += 1;
    setActiveAdjustToken(null);
    setAdjustingState(null);
    setAdjustmentError(null);
  }, []);

  const reset = useCallback((): void => {
    adjustTokenRef.current += 1;
    setActiveAdjustToken(null);
    setDraftResult(null);
    setSelectedCandidateIndex(0);
    setPublishedVersionIds([]);
    setAdjustingState(null);
    setAdjustmentError(null);
  }, []);

  const selectedVersionId = selectedCandidate?.versionId ?? draftResult?.versionId;

  return {
    draftResult,
    selectedCandidateIndex,
    isGenerating,
    isPublishing,
    // Preference violations are recomputed after a move, so moves wait for the preferences.
    canAdjust: slotPreferences !== undefined,
    isPublished:
      selectedVersionId !== undefined && publishedVersionIds.at(-1) === selectedVersionId,
    isArchived:
      selectedVersionId !== undefined &&
      publishedVersionIds.slice(0, -1).includes(selectedVersionId),
    adjustingEvent,
    targetWeekday,
    targetPair,
    adjustmentError,
    isAdjusting,
    adjustmentConflict,
    weekdayOptions,
    executionTimeMs: draftResult?.diagnostics?.timeMs ?? 0,
    scheduledEventsCount:
      draftResult?.candidateSummaries?.[selectedCandidateIndex]?.eventCount ??
      selectedCandidate?.events?.length ??
      0,
    generate,
    publish,
    startAdjust,
    adjustSlot,
    closeAdjust,
    selectCandidate: setSelectedCandidateIndex,
    changeTargetWeekday: (weekday) => {
      setAdjustmentError(null);
      setTargetWeekday(weekday);
    },
    changeTargetPair: (pair) => {
      setAdjustmentError(null);
      setTargetPair(pair);
    },
    reset,
  };
}
