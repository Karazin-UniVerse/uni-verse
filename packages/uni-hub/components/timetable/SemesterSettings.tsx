'use client';

import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, TextInput } from '@una';
import { ISO_DATE_LENGTH, MS_PER_DAY, SUNDAY } from '@core/constants/date';
import { RESPONSE_CODES } from '@core/constants/response-codes';
import { DEFAULT_NOMINAL_WEEKS } from '@core/constants/timetable';
import { getSemesterEndMs, parseIsoDate } from '@core/utils/timetable/calendar';
import { useLanguage, type FormatMessage } from '@uni-hub/i18n/LanguageContext';
import { invalidateSemesterCalendar } from '@uni-hub/queries/timetable/cache';
import { semesterCalendarQueryOptions } from '@uni-hub/queries/timetable/queries';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { hasHttpStatus } from '@uni-hub/utils/httpErrors';
import styles from './SemesterSettings.module.scss';

type SemesterDraft = { startDate?: string; weeks?: string };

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
  const [draft, setDraft] = useState<SemesterDraft>({});
  const calendar = useQuery({
    ...semesterCalendarQueryOptions(academicYear, semester),
    retry: false,
  });
  const isMissing = calendar.isError && hasHttpStatus(calendar.error, RESPONSE_CODES.NOT_FOUND);
  const isLoadError = calendar.isError && !isMissing;
  const savedStart = calendar.data?.startDate.slice(0, ISO_DATE_LENGTH) ?? '';
  const startDate = draft.startDate ?? savedStart;
  const weeks = draft.weeks ?? String(calendar.data?.teachingWeeks ?? DEFAULT_NOMINAL_WEEKS);
  const weekCount = Number(weeks);
  const valid =
    parseIsoDate(startDate) !== null && Number.isSafeInteger(weekCount) && weekCount > 0;
  const dirty =
    !calendar.data || startDate !== savedStart || weekCount !== calendar.data.teachingWeeks;

  const save = useMutation({
    mutationFn: async () => {
      if (!valid || isLoadError) {
        throw new Error(formatMessage('timetable.calendarError'));
      }

      return (
        await timetableApi.configureSemesterCalendar({
          academicYear,
          semester,
          startDate,
          teachingWeeks: weekCount,
          excludedDates: calendar.data?.excludedDates ?? [],
          makeupSaturdays: calendar.data?.makeupSaturdays ?? [],
        })
      ).data;
    },
    onSuccess: async (saved) => {
      const queryKey = timetableKeys.semesterCalendar(academicYear, semester);

      queryClient.setQueryData(queryKey, saved);
      setDraft({});
      await invalidateSemesterCalendar(queryClient, academicYear, semester);
    },
  });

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
            onChange={(event) =>
              setDraft((previous) => ({ ...previous, startDate: event.target.value }))
            }
          />
        </label>
        <label htmlFor={`${id}-weeks`}>
          {formatMessage('timetable.teachingWeeks')}
          <TextInput
            id={`${id}-weeks`}
            type="number"
            size="small"
            min={1}
            step={1}
            value={weeks}
            aria-describedby={
              valid && weekCount < DEFAULT_NOMINAL_WEEKS ? `${id}-saturdays` : undefined
            }
            disabled={isBusy}
            onChange={(event) =>
              setDraft((previous) => ({ ...previous, weeks: event.target.value }))
            }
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
            if (!save.isPending && !isLoadError) {
              save.mutate();
            }
          }}
        >
          {formatMessage('timetable.saveSemesterSettings')}
        </Button>
      )}
      {save.isError && (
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
