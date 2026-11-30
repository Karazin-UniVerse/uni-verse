import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SLOT_PREFERENCE_DAYS_PER_WEEK, type SlotPreference } from '@core/constants/timetable';
import type { SemesterCalendarResponse, SlotPreferenceItem } from '@core/types/timetable';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { invalidateSlotPreferences } from '@uni-hub/queries/timetable/cache';
import {
  mySlotPreferencesQueryOptions,
  preferenceSemestersQueryOptions,
} from '@uni-hub/queries/timetable/queries';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { getWeekdayNames } from '@uni-hub/utils/timetable';
import { setSlotPreference } from './helpers';

type SavePreferencesVariables = {
  semesterCalendarId: string;
  slots: SlotPreferenceItem[];
};

export type SlotPreferencesController = {
  semesters: SemesterCalendarResponse[];
  activeSemesterId: string;
  displayedSlots: SlotPreferenceItem[];
  weekdays: string[];
  isDirty: boolean;
  isBusy: boolean;
  isEmptySemesters: boolean;
  canEdit: boolean;
  hasError: boolean;
  hasLoadError: boolean;
  isRefetching: boolean;
  handleChange: (weekday: number, pair: number, preference?: SlotPreference) => void;
  handleSelectSemester: (targetId: string) => void;
  handleDiscard: () => void;
  handleSave: () => void;
  handleRetry: () => void;
};

/** Loads and saves a teacher's preferred and undesirable weekly slots per semester. */
export function useSlotPreferences(): SlotPreferencesController {
  const { formatMessage, localeTag } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [selectedSemesterId, setSelectedSemesterId] = useState('');
  const [draftSlots, setDraftSlots] = useState<SlotPreferenceItem[] | null>(null);

  const semestersQuery = useQuery(preferenceSemestersQueryOptions);
  const semesters = useMemo(() => semestersQuery.data ?? [], [semestersQuery.data]);
  const activeSemesterId = selectedSemesterId || semesters[0]?.id || '';
  const preferencesQuery = useQuery(mySlotPreferencesQueryOptions(activeSemesterId));

  const saveMutation = useMutation({
    mutationFn: async ({ semesterCalendarId, slots }: SavePreferencesVariables) => {
      const response = await timetableApi.saveMySlotPreferences(semesterCalendarId, {
        slots: slots.map(({ weekday, pair, preference }) => ({ weekday, pair, preference })),
      });

      return response.data;
    },
    onSuccess: async (savedSlots, variables) => {
      queryClient.setQueryData(
        timetableKeys.mySlotPreferences(variables.semesterCalendarId),
        savedSlots,
      );
      setDraftSlots(null);
      toast.success(formatMessage('preferences.savedSuccess'));
      await invalidateSlotPreferences(queryClient, variables.semesterCalendarId);
    },
  });

  const isDirty = draftSlots !== null;
  const isBusy = semestersQuery.isLoading || preferencesQuery.isLoading || saveMutation.isPending;
  const isEmptySemesters =
    !semestersQuery.isLoading && !semestersQuery.isError && semesters.length === 0;
  const canEdit = Boolean(activeSemesterId) && preferencesQuery.isSuccess && !isBusy;
  const hasLoadError = semestersQuery.isError || preferencesQuery.isError;
  const hasError = hasLoadError || saveMutation.isError;
  const displayedSlots = draftSlots ?? preferencesQuery.data ?? [];

  const weekdays = useMemo(
    () =>
      getWeekdayNames(localeTag, 'short', SLOT_PREFERENCE_DAYS_PER_WEEK).map(
        (name) => name.charAt(0).toUpperCase() + name.slice(1),
      ),
    [localeTag],
  );

  const { reset: resetSaveMutation, mutate: mutatePreferences, isPending: isSaving } = saveMutation;

  const handleChange = useCallback(
    (weekday: number, pair: number, preference?: SlotPreference): void => {
      resetSaveMutation();
      setDraftSlots((previous) =>
        setSlotPreference({
          slots: previous ?? preferencesQuery.data ?? [],
          weekday,
          pair,
          preference,
        }),
      );
    },
    [preferencesQuery.data, resetSaveMutation],
  );

  const handleSelectSemester = useCallback(
    (targetId: string): void => {
      resetSaveMutation();
      setSelectedSemesterId(targetId);
      setDraftSlots(null);
    },
    [resetSaveMutation],
  );

  const handleDiscard = useCallback((): void => {
    setDraftSlots(null);
    resetSaveMutation();
  }, [resetSaveMutation]);

  const handleSave = useCallback((): void => {
    if (!canEdit || draftSlots === null || !activeSemesterId || isSaving) {
      return;
    }

    mutatePreferences({ semesterCalendarId: activeSemesterId, slots: draftSlots });
  }, [activeSemesterId, canEdit, draftSlots, isSaving, mutatePreferences]);

  const handleRetry = useCallback((): void => {
    if (semestersQuery.isError) {
      void semestersQuery.refetch();
    }

    if (preferencesQuery.isError) {
      void preferencesQuery.refetch();
    }
  }, [preferencesQuery, semestersQuery]);

  return {
    semesters,
    activeSemesterId,
    displayedSlots,
    weekdays,
    isDirty,
    isBusy,
    isEmptySemesters,
    canEdit,
    hasError,
    hasLoadError,
    isRefetching: semestersQuery.isFetching || preferencesQuery.isFetching,
    handleChange,
    handleSelectSemester,
    handleDiscard,
    handleSave,
    handleRetry,
  };
}
