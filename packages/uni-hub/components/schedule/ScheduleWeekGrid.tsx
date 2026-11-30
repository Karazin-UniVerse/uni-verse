import React from 'react';
import { PAIR_SCHEDULE } from '@core/constants/timetable';
import { useToday } from '@uni-hub/hooks/useToday';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import { formatScheduleDate, getEventPairs, getPairNumber, isSameDay } from './helpers';
import { ScheduleEventCard } from './ScheduleEventCard';
import styles from './ScheduleView.module.scss';

import type { ScheduleWeekGridProps } from './ScheduleView.types';

// Keep the morning block visible even on a light week so the grid does not collapse.
const MIN_VISIBLE_PAIRS = 4;

/** Pairs as rows and Monday to Saturday as columns. */
export const ScheduleWeekGrid: React.FC<ScheduleWeekGridProps> = ({
  days,
  getEventsForDate,
  locale,
  ...actions
}) => {
  const { formatMessage } = useLanguage();
  const today = useToday();
  const eventsByDay = days.map((day) => getEventsForDate(day));
  const lastPair = Math.max(
    MIN_VISIBLE_PAIRS,
    ...eventsByDay.flat().flatMap((event) => getEventPairs(event)),
  );
  const pairs = PAIR_NUMBERS.filter((pair) => pair <= lastPair);

  return (
    <div
      className={styles.weekGrid}
      role="region"
      tabIndex={0}
      aria-label={formatMessage('schedule.modeWeek')}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">{formatMessage('timetable.pairHeader')}</th>
            {days.map((day) => (
              <th
                key={day.toISOString()}
                scope="col"
                className={isSameDay(day, today) ? styles.todayColumn : undefined}
              >
                <span className={styles.weekdayName}>
                  {formatScheduleDate(day, { weekday: 'short' }, locale)}
                </span>
                <span
                  className={`${styles.dateBadge} ${isSameDay(day, today) ? styles.todayBadge : ''}`}
                >
                  {day.getDate()}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pairs.map((pair) => (
            <tr key={pair}>
              <th scope="row" className={styles.pairCell}>
                <strong>{pair}</strong>
                <span>
                  {PAIR_SCHEDULE[pair].start}–{PAIR_SCHEDULE[pair].end}
                </span>
              </th>
              {days.map((day, index) => {
                const dayEvents = eventsByDay[index];
                const startingEvents = dayEvents.filter(
                  (event) => getPairNumber(event.start) === pair,
                );
                const continuingEvents = dayEvents.filter((event) => {
                  const occupiedPairs = getEventPairs(event);

                  return occupiedPairs[0] < pair && occupiedPairs.includes(pair);
                });

                return (
                  <td
                    key={day.toISOString()}
                    className={isSameDay(day, today) ? styles.todayColumn : undefined}
                  >
                    {startingEvents.map((event) => (
                      <ScheduleEventCard key={event.id} event={event} isDense {...actions} />
                    ))}
                    {continuingEvents.map((event) => (
                      <div
                        key={`${event.id}-cont-${pair}`}
                        className={`${styles.continuingCard} ${styles[event.type]}`}
                      >
                        {event.title}
                      </div>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
