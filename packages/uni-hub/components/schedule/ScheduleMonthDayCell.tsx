import React from 'react';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { formatScheduleDate, formatScheduleTime, groupDayEvents } from './helpers';
import styles from './ScheduleView.module.scss';

import type { ScheduleMonthDayCellProps } from './ScheduleView.types';

const VISIBLE_ROWS = 3;

export const ScheduleMonthDayCell: React.FC<ScheduleMonthDayCellProps> = ({
  day,
  events,
  inMonth,
  isToday,
  locale,
  getTypeName,
  onSelect,
}) => {
  const { formatMessage } = useLanguage();
  const groups = inMonth ? groupDayEvents(events) : [];
  const hiddenCount = groups.length - VISIBLE_ROWS;
  const labelValues = {
    date: formatScheduleDate(day, { day: 'numeric', month: 'long' }, locale),
    count: inMonth ? events.length : 0,
  };

  return (
    <button
      type="button"
      className={`${styles.monthCell} ${inMonth ? '' : styles.outMonth} ${isToday ? styles.today : ''}`}
      aria-label={
        groups.length > 0
          ? formatMessage('schedule.dayCellEventsLabel', {
              ...labelValues,
              events: groups
                .map((group) => `${formatScheduleTime(group.start, locale)} ${group.title}`)
                .join(', '),
            })
          : formatMessage('schedule.dayCellLabel', labelValues)
      }
      onClick={onSelect}
    >
      <span className={styles.monthCellHead}>
        <span className={`${styles.dateBadge} ${isToday ? styles.todayBadge : ''}`}>
          {day.getDate()}
        </span>
        {hiddenCount > 0 && (
          <span className={styles.moreEvents}>
            {formatMessage('schedule.moreEvents', { count: hiddenCount })}
          </span>
        )}
      </span>
      {groups.length > 0 && (
        <span className={styles.monthEventList}>
          {groups.slice(0, VISIBLE_ROWS).map((group) => (
            <span
              key={group.key}
              title={`${group.title} · ${group.types.map(getTypeName).join(', ')}`}
              className={`${styles.monthEventRow} ${styles[group.types[0]]}`}
            >
              <span className={styles.monthTime}>{formatScheduleTime(group.start, locale)}</span>
              <span className={styles.dot} aria-hidden="true" />
              <span className={styles.monthEvent}>{group.title}</span>
              {group.types.length > 1 && (
                <span className={styles.monthTypes}>{group.types.map(getTypeName).join('+')}</span>
              )}
            </span>
          ))}
        </span>
      )}
    </button>
  );
};
