import React from 'react';
import { Empty } from '@una';
import { PAIR_SCHEDULE } from '@core/constants/timetable';
import { useToday } from '@uni-hub/hooks/useToday';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import {
  addDays,
  formatScheduleDate,
  formatScheduleTime,
  getEventPairs,
  getPairNumber,
} from './helpers';
import { ScheduleDotCalendar } from './ScheduleDotCalendar';
import { ScheduleEventCard } from './ScheduleEventCard';
import { ScheduleNav } from './ScheduleNav';
import { ScheduleWeekStrip } from './ScheduleWeekStrip';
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
  const today = useToday();
  const events = getEventsForDate(selectedDate);
  const lastPair = Math.max(0, ...events.flatMap((event) => getEventPairs(event)));
  const pairs = PAIR_NUMBERS.filter((pair) => pair <= lastPair);
  const summaryPairs = new Set(events.flatMap((event) => getEventPairs(event))).size;
  const earliestStart =
    events.length > 0 ? new Date(Math.min(...events.map((event) => event.start.getTime()))) : null;
  const latestEnd =
    events.length > 0 ? new Date(Math.max(...events.map((event) => event.end.getTime()))) : null;

  const summary = earliestStart && latestEnd && (
    <dl className={styles.daySummary}>
      <div>
        <dt>{formatMessage('schedule.summaryPairs')}</dt>
        <dd>{summaryPairs}</dd>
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
          const pairEvents = events.filter((event) => getPairNumber(event.start) === pair);
          const continuingEvents = events.filter((event) => {
            const occupiedPairs = getEventPairs(event);

            return occupiedPairs[0] < pair && occupiedPairs.includes(pair);
          });
          const isFreeSlot = pairEvents.length === 0 && continuingEvents.length === 0;

          let slotContent: React.ReactNode;

          if (pairEvents.length > 0) {
            slotContent = pairEvents.map((event) => (
              <ScheduleEventCard key={event.id} event={event} {...actions} />
            ));
          } else if (continuingEvents.length > 0) {
            slotContent = (
              <span className={styles.continuingSlot}>
                {continuingEvents.map((event) => event.title).join(', ')}
              </span>
            );
          } else {
            slotContent = (
              <span className={styles.freeSlotLabel}>{formatMessage('schedule.freePair')}</span>
            );
          }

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
        onPrev={() => onSelectDate(addDays(selectedDate, -1))}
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
