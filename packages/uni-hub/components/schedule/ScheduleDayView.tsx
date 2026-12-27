import React from 'react';
import { Empty } from '@una';
import { PAIR_SCHEDULE } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import {
  addDays,
  formatScheduleDate,
  formatScheduleTime,
  getDaySummary,
  getPairSlotEvents,
  getPreviousTeachingDay,
} from './helpers';
import { ScheduleDotCalendar } from './ScheduleDotCalendar';
import { ScheduleEventCard } from './ScheduleEventCard';
import { ScheduleNav } from './ScheduleNav';
import { ScheduleWeekStrip } from './ScheduleWeekStrip';
import { useScheduleToday } from './useScheduleToday';
import styles from './ScheduleView.module.scss';

import type { ScheduleDayViewProps } from './ScheduleView.types';

export const ScheduleDayView: React.FC<ScheduleDayViewProps> = ({
  selectedDate,
  onSelectDate,
  getEventsForDate,
  locale,
  weekdays,
  isCompact = false,
  ...actions
}) => {
  const { formatMessage } = useLanguage();
  const today = useScheduleToday();
  const events = getEventsForDate(selectedDate);
  const { lastPair, occupiedPairs, earliestStart, latestEnd } = getDaySummary(events);
  const pairs = PAIR_NUMBERS.filter((pair) => pair <= lastPair);

  const summary = earliestStart && latestEnd && (
    <dl className={styles.daySummary}>
      <div>
        <dt>{formatMessage('schedule.summaryPairs')}</dt>
        <dd>{occupiedPairs}</dd>
      </div>
      <div>
        <dt>{formatMessage('schedule.summaryHours')}</dt>
        <dd>
          {formatScheduleTime(earliestStart, locale)}–{formatScheduleTime(latestEnd, locale)}
        </dd>
      </div>
    </dl>
  );

  const timeline =
    events.length > 0 ? (
      <ol className={styles.timeline}>
        {pairs.map((pair) => {
          const { starting: pairEvents, continuing: continuingEvents } = getPairSlotEvents(
            events,
            pair,
          );
          const isFreeSlot = pairEvents.length === 0 && continuingEvents.length === 0;
          const slotContent = isFreeSlot ? (
            <span className={styles.freeSlotLabel}>{formatMessage('schedule.freePair')}</span>
          ) : (
            <>
              {pairEvents.map((event) => (
                <ScheduleEventCard key={event.id} event={event} {...actions} />
              ))}
              {continuingEvents.length > 0 && (
                <span className={styles.continuingSlot}>
                  {continuingEvents.map((event) => event.title).join(', ')}
                </span>
              )}
            </>
          );

          return (
            <li
              key={pair}
              className={`${styles.timelineItem} ${isFreeSlot ? styles.freeSlot : ''}`}
            >
              <span className={styles.pairCell}>
                <strong>{formatMessage('schedule.pairNumber', { pair })}</strong>
                <span>
                  {PAIR_SCHEDULE[pair].start}–{PAIR_SCHEDULE[pair].end}
                </span>
              </span>
              <div className={styles.slotEvents}>{slotContent}</div>
            </li>
          );
        })}
      </ol>
    ) : (
      <Empty description={formatMessage('schedule.noClasses')} />
    );

  return (
    <section className={styles.panel}>
      <ScheduleNav
        title={formatMessage('schedule.scheduleForDate', {
          date: formatScheduleDate(
            selectedDate,
            { day: 'numeric', month: 'long', year: 'numeric' },
            locale,
          ),
        })}
        prevLabel={formatMessage('schedule.prevDay')}
        nextLabel={formatMessage('schedule.nextDay')}
        onPrev={() => onSelectDate(getPreviousTeachingDay(selectedDate))}
        onNext={() => onSelectDate(addDays(selectedDate, 1))}
        onToday={() => onSelectDate(today ?? new Date())}
      />

      {isCompact ? (
        <>
          <ScheduleWeekStrip
            selectedDate={selectedDate}
            getEventsForDate={getEventsForDate}
            onSelectDate={onSelectDate}
            locale={locale}
          />
          {summary}
          {timeline}
        </>
      ) : (
        <div className={styles.dayLayout}>
          <div className={styles.dayMain}>{timeline}</div>
          <aside className={styles.dayAside}>
            <ScheduleDotCalendar
              monthDate={selectedDate}
              selectedDate={selectedDate}
              getEventsForDate={getEventsForDate}
              onSelectDate={onSelectDate}
              locale={locale}
              weekdays={weekdays}
            />
            {summary}
          </aside>
        </div>
      )}
    </section>
  );
};
