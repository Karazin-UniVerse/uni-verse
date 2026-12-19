import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SLOT_PREFERENCE_DAYS_PER_WEEK, type SlotPreference } from '@core/constants/timetable';
import type { SemesterCalendarResponse, SlotPreferenceItem } from '@core/types/timetable';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { invalidateSemesterSlotPreferences } from '@uni-hub/queries/timetable/cache';
import {
  mySlotPreferencesQueryOptions,
  preferenceSemestersQueryOptions,
} from '@uni-hub/queries/timetable/queries';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { getWeekdayNames } from '@uni-hub/utils/timetable';
import { setSlotPreference } from './slot-preferences';

type SavePreferencesVariables = {
  semesterCalendarId: string;
  slots: SlotPreferenceItem[];
};

type SlotPreferencesController = {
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
  isFetching: boolean;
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
    onSuccess: (savedSlots, variables) => {
      queryClient.setQueryData(
        timetableKeys.mySlotPreferences(variables.semesterCalendarId),
        savedSlots,
      );
      setDraftSlots(null);
      toast.success(formatMessage('preferences.savedSuccess'));
      void invalidateSemesterSlotPreferences(queryClient, variables.semesterCalendarId);
    },
  });

  // Any edit locks the semester switch until Save or Discard, even if it ends back at the server state.
  const isDirty = draftSlots !== null;
  const isBusy = semestersQuery.isLoading || preferencesQuery.isLoading || saveMutation.isPending;
  const isEmptySemesters =
    !semestersQuery.isLoading && !semestersQuery.isError && semesters.length === 0;
  const canEdit = Boolean(activeSemesterId) && preferencesQuery.isSuccess && !isBusy;
  const hasLoadError = semestersQuery.isError || preferencesQuery.isError;
  const hasError = hasLoadError || saveMutation.isError;
  const displayedSlots = draftSlots ?? preferencesQuery.data ?? [];

  const weekdays = useMemo(
    () => getWeekdayNames(localeTag, 'short', SLOT_PREFERENCE_DAYS_PER_WEEK),
    [localeTag],
  );

  const { reset: resetSaveMutation, mutate: mutatePreferences } = saveMutation;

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
    if (!canEdit || draftSlots === null) {
      return;
    }

    mutatePreferences({ semesterCalendarId: activeSemesterId, slots: draftSlots });
  }, [activeSemesterId, canEdit, draftSlots, mutatePreferences]);

  const { isError: isSemestersError, refetch: refetchSemesters } = semestersQuery;
  const { isError: isPreferencesError, refetch: refetchPreferences } = preferencesQuery;

  const handleRetry = useCallback((): void => {
    if (isSemestersError) {
      void refetchSemesters();
    }

    if (isPreferencesError) {
      void refetchPreferences();
    }
  }, [isPreferencesError, isSemestersError, refetchPreferences, refetchSemesters]);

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
    isFetching: semestersQuery.isFetching || preferencesQuery.isFetching,
    handleChange,
    handleSelectSemester,
    handleDiscard,
    handleSave,
    handleRetry,
  };
}
