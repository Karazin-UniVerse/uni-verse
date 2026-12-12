'use client';

import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, TextInput } from '@una';
import { ISO_DATE_LENGTH, MS_PER_DAY, SUNDAY } from '@core/constants/date';
import { RESPONSE_CODES } from '@core/constants/response-codes';
import { DEFAULT_NOMINAL_WEEKS, MAX_TEACHING_WEEKS } from '@core/constants/timetable';
import type { CreateSemesterCalendarRequest } from '@core/types/timetable';
import { getSemesterEndMs, parseIsoDate } from '@core/utils/timetable/calendar';
import { useLanguage, type FormatMessage } from '@uni-hub/i18n/LanguageContext';
import { invalidateSemesterCalendar } from '@uni-hub/queries/timetable/cache';
import { semesterCalendarQueryOptions } from '@uni-hub/queries/timetable/queries';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { hasHttpStatus } from '@uni-hub/utils/httpErrors';
import styles from './SemesterSettings.module.scss';

type SemesterDraft = { key: string; startDate?: string; weeks?: string };

type SemesterStatusParams = {
  ready: boolean;
  isMissing: boolean;
  isLoading: boolean;
  startDate: string;
  weekCount: number;
  localeTag: string;
  formatMessage: FormatMessage;
};

/** The last class day: teaching weeks run seven days from the start, and Sunday has no classes. */
const getLastTeachingDay = (startDate: string, weeks: number): Date => {
  const startMs = parseIsoDate(startDate) ?? Date.parse(`${startDate}T00:00:00Z`);
  const lastDayMs = getSemesterEndMs(startMs, weeks) - MS_PER_DAY;

  return new Date(new Date(lastDayMs).getUTCDay() === SUNDAY ? lastDayMs - MS_PER_DAY : lastDayMs);
};

const getSemesterStatusMessage = ({
  ready,
  isMissing,
  isLoading,
  startDate,
  weekCount,
  localeTag,
  formatMessage,
}: SemesterStatusParams): string => {
  if (ready) {
    return formatMessage('timetable.semesterSavedUntil', {
      end: new Intl.DateTimeFormat(localeTag, {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(getLastTeachingDay(startDate, weekCount)),
    });
  }

  if (isMissing && !isLoading) {
    return formatMessage('timetable.semesterMissing');
  }

  return formatMessage('timetable.semesterUnsaved');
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
  const id = useId();
  const queryClient = useQueryClient();
  const semesterKey = `${academicYear}-${semester}`;
  const [draft, setDraft] = useState<SemesterDraft>({ key: semesterKey });
  const activeDraft = draft.key === semesterKey ? draft : { key: semesterKey };
  const calendar = useQuery({
    ...semesterCalendarQueryOptions(academicYear, semester),
    retry: false,
  });
  const isMissing = calendar.isError && hasHttpStatus(calendar.error, RESPONSE_CODES.NOT_FOUND);
  const isLoadError = calendar.isError && !isMissing;
  const savedStart = calendar.data?.startDate.slice(0, ISO_DATE_LENGTH) ?? '';
  const startDate = activeDraft.startDate ?? savedStart;
  const weeks = activeDraft.weeks ?? String(calendar.data?.teachingWeeks ?? DEFAULT_NOMINAL_WEEKS);
  const weekCount = Number(weeks);
  const valid =
    parseIsoDate(startDate) !== null &&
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

  const ready = calendar.isSuccess && !dirty && valid && !save.isPending;
  const isBusy = calendar.isLoading || save.isPending || isLoadError;

  useEffect(() => {
    onReadyChange(ready);
  }, [onReadyChange, ready]);

  const status = getSemesterStatusMessage({
    ready,
    isMissing: !calendar.data && (isMissing || !calendar.isError),
    isLoading: calendar.isLoading,
    startDate,
    weekCount,
    localeTag,
    formatMessage,
  });

  return (
    <section className={styles.root} aria-label={formatMessage('timetable.semesterSettings')}>
      <div className={styles.fields}>
        <label htmlFor={`${id}-start`}>
          {formatMessage('timetable.semesterStart')}
          <TextInput
            id={`${id}-start`}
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
        <label htmlFor={`${id}-weeks`}>
          {formatMessage('timetable.teachingWeeks')}
          <TextInput
            id={`${id}-weeks`}
            type="number"
            size="small"
            min={1}
            max={MAX_TEACHING_WEEKS}
            step={1}
            value={weeks}
            aria-describedby={
              valid && weekCount < DEFAULT_NOMINAL_WEEKS ? `${id}-saturdays` : undefined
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
            <output id={`${id}-saturdays`} className={styles.status}>
              {formatMessage('timetable.shortSemesterSaturdays')}
            </output>
          )}
          <output className={ready ? styles.ready : styles.status}>{status}</output>
        </>
      )}
      {!isLoadError && dirty && (
        <Button
          type="button"
          size="small"
          disabled={!valid || isBusy}
          onClick={() => {
            if (!save.isPending && valid && !isLoadError) {
              save.mutate({
                academicYear,
                semester,
                startDate,
                teachingWeeks: weekCount,
                excludedDates: calendar.data?.excludedDates ?? [],
                makeupSaturdays: calendar.data?.makeupSaturdays ?? [],
              });
            }
          }}
        >
          {formatMessage('timetable.saveSemesterSettings')}
        </Button>
      )}
      {isSaveErrorForSemester && (
        <p role="alert">
          {formatMessage(
            hasHttpStatus(save.error, RESPONSE_CODES.CONFLICT)
              ? 'timetable.calendarPublishedConflict'
              : 'timetable.calendarError',
          )}
        </p>
      )}
    </section>
  );
}
