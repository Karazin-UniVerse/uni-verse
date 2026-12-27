import React from 'react';
import { ISO_DATE_LENGTH } from '@core/constants/date';
import { TIMETABLE_WEEK_PARITY } from '@core/constants/timetable';
import type { AutomaticMakeupDay } from '@core/types/timetable';
import { parseIsoDate } from '@core/utils/timetable/calendar';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { formatDateLabel } from '@uni-hub/utils/timetable';
import { DAY_LABEL_KEYS, getSourceWeekParity } from './helpers';
import styles from './TimetableManagement.module.scss';

type MakeupDaysNoticeProps = {
  automaticMakeupDays: AutomaticMakeupDay[];
  compactSaturdayDates: string[];
  semesterStartDate: string;
};

const getSourceWeekdayLabelKey = (
  sourceDate: string,
): (typeof DAY_LABEL_KEYS)[number] | undefined => {
  const dateMs = parseIsoDate(sourceDate.slice(0, ISO_DATE_LENGTH));
  const day = dateMs === null ? 0 : new Date(dateMs).getUTCDay();

  return DAY_LABEL_KEYS[day - 1];
};

/** Displays makeup Saturdays for short semesters (either mapped days or compact dates). */
export const MakeupDaysNotice: React.FC<MakeupDaysNoticeProps> = ({
  automaticMakeupDays,
  compactSaturdayDates,
  semesterStartDate,
}) => {
  const { formatMessage, localeTag } = useLanguage();

  if (automaticMakeupDays.length > 0) {
    return (
      <section aria-label={formatMessage('timetable.makeupDaysTitle')}>
        <h4>{formatMessage('timetable.makeupDaysTitle')}</h4>
        <ul>
          {automaticMakeupDays.map(({ date, sourceDate }) => {
            const weekdayKey = getSourceWeekdayLabelKey(sourceDate);
            const parityKey =
              getSourceWeekParity(sourceDate, semesterStartDate) === TIMETABLE_WEEK_PARITY.NUMERATOR
                ? 'timetable.weekNumerator'
                : 'timetable.weekDenominator';

            return (
              <li key={date}>
                {formatMessage('timetable.makeupDayItem', {
                  date: formatDateLabel(date, localeTag),
                  sourceDate: formatDateLabel(sourceDate, localeTag),
                  weekday: weekdayKey ? formatMessage(weekdayKey) : sourceDate,
                  parity: formatMessage(parityKey),
                })}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  if (compactSaturdayDates.length > 0) {
    return (
      <section aria-label={formatMessage('timetable.makeupDaysTitle')}>
        <h4>{formatMessage('timetable.makeupDaysTitle')}</h4>
        <p className={styles.summaryHint}>{formatMessage('timetable.compactSaturdaysNote')}</p>
        <ul>
          {compactSaturdayDates.map((date) => (
            <li key={date}>{formatDateLabel(date, localeTag)}</li>
          ))}
        </ul>
      </section>
    );
  }

  return null;
};
