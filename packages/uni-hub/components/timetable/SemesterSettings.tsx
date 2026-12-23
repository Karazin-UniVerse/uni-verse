'use client';

import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, TextInput } from '@una';
import { ISO_DATE_LENGTH, MS_PER_DAY, SUNDAY } from '@core/constants/date';
import { RESPONSE_CODES } from '@core/constants/response-codes';
import {
  DEFAULT_NOMINAL_WEEKS,
  MAX_TEACHING_WEEKS,
  SEMESTER_CALENDAR_ERROR,
} from '@core/constants/timetable';
import type { CreateSemesterCalendarRequest } from '@core/types/timetable';
import { getSemesterEndMs, parseIsoDate } from '@core/utils/timetable/calendar';
import { useLanguage, type FormatMessage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import { invalidateSemesterCalendar } from '@uni-hub/queries/timetable/cache';
import { semesterCalendarQueryOptions } from '@uni-hub/queries/timetable/queries';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { hasHttpStatus } from '@uni-hub/utils/httpErrors';
import styles from './SemesterSettings.module.scss';

type SemesterDraft = { key: string; startDate?: string; weeks?: string };

type SemesterStatusParams = {
  isLoading: boolean;
  ready: boolean;
  isMissing: boolean;
  startMs: number | null;
  weekCount: number;
  localeTag: string;
  formatMessage: FormatMessage;
};

/** The last class day: teaching weeks run seven days from the start, and Sunday has no classes. */
const getLastTeachingDay = (startMs: number, weeks: number): Date => {
  const lastDayMs = getSemesterEndMs(startMs, weeks) - MS_PER_DAY;

  return new Date(new Date(lastDayMs).getUTCDay() === SUNDAY ? lastDayMs - MS_PER_DAY : lastDayMs);
};

const getSemesterStatusMessage = ({
  isLoading,
  ready,
  isMissing,
  startMs,
  weekCount,
  localeTag,
  formatMessage,
}: SemesterStatusParams): string => {
  if (isLoading) {
    return formatMessage('timetable.semesterLoading');
  }

  if (ready && startMs !== null) {
    return formatMessage('timetable.semesterSavedUntil', {
      end: new Intl.DateTimeFormat(localeTag, {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(getLastTeachingDay(startMs, weekCount)),
    });
  }

  if (isMissing) {
    return formatMessage('timetable.semesterMissing');
  }

  return formatMessage('timetable.semesterUnsaved');
};

const getSaveErrorKey = (failure: Error): TranslationKey => {
  if (failure.message.includes(SEMESTER_CALENDAR_ERROR.CHANGED_CONCURRENTLY)) {
    return 'timetable.calendarChangedConcurrently';
  }

  return hasHttpStatus(failure, RESPONSE_CODES.CONFLICT)
    ? 'timetable.calendarPublishedConflict'
    : 'timetable.calendarError';
};

type SemesterSettingsProps = {
  academicYear: string;
  semester: number;
  onReadyChange: (ready: boolean) => void;
};

export function SemesterSettings({
  academicYear,
  semester,
  onReadyChange,
}: Readonly<SemesterSettingsProps>): React.JSX.Element {
  const { formatMessage, localeTag } = useLanguage();
  const baseId = useId();
  const queryClient = useQueryClient();
  const semesterKey = `${academicYear}-${semester}`;
  const [draft, setDraft] = useState<SemesterDraft>({ key: semesterKey });
  const activeDraft = draft.key === semesterKey ? draft : { key: semesterKey };
  const calendar = useQuery({
    ...semesterCalendarQueryOptions(academicYear, semester),
    retry: false,
  });
  const isMissing = calendar.isError && hasHttpStatus(calendar.error, RESPONSE_CODES.NOT_FOUND);
  const isLoadError = hasLoadFailed(calendar) && !isMissing;
  const savedStart = calendar.data?.startDate.slice(0, ISO_DATE_LENGTH) ?? '';
  const startDate = activeDraft.startDate ?? savedStart;
  const weeks = activeDraft.weeks ?? String(calendar.data?.teachingWeeks ?? DEFAULT_NOMINAL_WEEKS);
  const weekCount = Number(weeks);
  const startMs = parseIsoDate(startDate);
  const valid =
    startMs !== null &&
    Number.isSafeInteger(weekCount) &&
    weekCount > 0 &&
    weekCount <= MAX_TEACHING_WEEKS;
  const dirty =
    !calendar.data || startDate !== savedStart || weekCount !== calendar.data.teachingWeeks;

  const save = useMutation({
    mutationFn: async (payload: CreateSemesterCalendarRequest) =>
      (await timetableApi.configureSemesterCalendar(payload)).data,
    onSuccess: async (saved, variables) => {
      const savedKey = `${variables.academicYear}-${variables.semester}`;
      const queryKey = timetableKeys.semesterCalendar(variables.academicYear, variables.semester);

      queryClient.setQueryData(queryKey, saved);
      setDraft((previous) => (previous.key === savedKey ? { key: savedKey } : previous));
      await invalidateSemesterCalendar(queryClient, variables.academicYear, variables.semester);
    },
  });

  const isSaveErrorForSemester =
    save.isError &&
    (!save.variables ||
      `${save.variables.academicYear}-${save.variables.semester}` === semesterKey);

  const ready = !dirty && valid && !save.isPending;
  const isBusy = calendar.isPending || save.isPending || isLoadError;

  useEffect(() => {
    onReadyChange(ready);

    return () => onReadyChange(false);
  }, [onReadyChange, ready]);

  const status = getSemesterStatusMessage({
    isLoading: calendar.isPending,
    ready,
    isMissing,
    startMs,
    weekCount,
    localeTag,
    formatMessage,
  });

  return (
    <section className={styles.root} aria-label={formatMessage('timetable.semesterSettings')}>
      <div className={styles.fields}>
        <label htmlFor={`${baseId}-start`}>
          {formatMessage('timetable.semesterStart')}
          <TextInput
            id={`${baseId}-start`}
            type="date"
            size="small"
            value={startDate}
            disabled={isBusy}
            onChange={(event) => {
              save.reset();
              setDraft((previous) => ({
                ...(previous.key === semesterKey ? previous : { key: semesterKey }),
                startDate: event.target.value,
              }));
            }}
          />
        </label>
        <label htmlFor={`${baseId}-weeks`}>
          {formatMessage('timetable.teachingWeeks')}
          <TextInput
            id={`${baseId}-weeks`}
            type="number"
            size="small"
            min={1}
            max={MAX_TEACHING_WEEKS}
            step={1}
            value={weeks}
            aria-describedby={
              valid && weekCount < DEFAULT_NOMINAL_WEEKS ? `${baseId}-saturdays` : undefined
            }
            disabled={isBusy}
            onChange={(event) => {
              save.reset();
              setDraft((previous) => ({
                ...(previous.key === semesterKey ? previous : { key: semesterKey }),
                weeks: event.target.value,
              }));
            }}
          />
        </label>
      </div>
      {isLoadError ? (
        <div className={styles.loadError} role="alert">
          <span>{formatMessage('timetable.semesterLoadError')}</span>
          <Button
            type="button"
            size="small"
            variant="secondary"
            disabled={calendar.isFetching}
            onClick={() => void calendar.refetch()}
          >
            {formatMessage('timetable.retryLoad')}
          </Button>
        </div>
      ) : (
        <>
          {valid && weekCount < DEFAULT_NOMINAL_WEEKS && (
            <output id={`${baseId}-saturdays`} className={styles.status}>
              {formatMessage('timetable.shortSemesterSaturdays')}
            </output>
          )}
          <output className={ready ? styles.ready : styles.status}>{status}</output>
        </>
      )}
      {!isLoadError && calendar.isFetched && dirty && (
        <Button
          type="button"
          size="small"
          disabled={!valid || isBusy}
          onClick={() =>
            save.mutate({
              academicYear,
              semester,
              startDate,
              teachingWeeks: weekCount,
              excludedDates: calendar.data?.excludedDates ?? [],
              makeupSaturdays: calendar.data?.makeupSaturdays ?? [],
            })
          }
        >
          {formatMessage('timetable.saveSemesterSettings')}
        </Button>
      )}
      {isSaveErrorForSemester && (
        <p className={styles.loadError} role="alert">
          {formatMessage(getSaveErrorKey(save.error))}
        </p>
      )}
    </section>
  );
}
