import React, { useId, useMemo, useRef, useState } from 'react';
import { PAIR_SCHEDULE, SLOT_PREFERENCE } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { getWeekdayNames } from '@uni-hub/utils/timetable';
import {
  countDayEvents,
  DAY_LABEL_KEYS,
  getRovingTargetIndex,
  getSlotPreference,
  PREVIEW_DAYS,
  PREVIEW_PAIRS,
} from './helpers';
import { ScheduleEventCard } from './ScheduleEventCard';
import type { ScheduleViewProps } from './SchedulePreview.types';
import styles from './SchedulePreview.module.scss';

export const ScheduleDayAgenda: React.FC<ScheduleViewProps> = ({
  slots,
  academicGroups,
  preferences,
  onAdjust,
  highlightTeacherId,
}) => {
  const { formatMessage, localeTag } = useLanguage();
  const baseId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [chosenDay, setChosenDay] = useState<number | null>(null);
  const firstBusyDay =
    PREVIEW_DAYS.find((day) => countDayEvents(slots, day) > 0) ?? PREVIEW_DAYS[0];
  const isValidChosenDay = chosenDay !== null && PREVIEW_DAYS.some((day) => day === chosenDay);
  const activeDay = isValidChosenDay ? chosenDay : firstBusyDay;
  const dayPairs = PREVIEW_PAIRS.filter(
    (pair) => (slots.get(`${activeDay}-${pair}`)?.length ?? 0) > 0,
  );
  const fullDayNames = useMemo(
    () => getWeekdayNames(localeTag, 'long', PREVIEW_DAYS.length),
    [localeTag],
  );

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void => {
    const targetIndex = getRovingTargetIndex(event.key, currentIndex, PREVIEW_DAYS.length);

    if (targetIndex === null) {
      return;
    }

    const nextDay = PREVIEW_DAYS[targetIndex];

    if (nextDay === undefined) {
      return;
    }

    event.preventDefault();
    setChosenDay(nextDay);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[targetIndex]?.focus();
  };

  return (
    <div className={styles.agenda}>
      <div
        ref={tabsRef}
        className={styles.dayTabs}
        role="tablist"
        aria-label={formatMessage('timetable.previewTitle')}
      >
        {PREVIEW_DAYS.map((day, index) => {
          const count = countDayEvents(slots, day);
          const fullName = fullDayNames[day - 1] ?? '';
          const isSelected = day === activeDay;

          return (
            <button
              key={day}
              type="button"
              role="tab"
              id={`${baseId}-tab-${day}`}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel`}
              tabIndex={isSelected ? 0 : -1}
              aria-label={formatMessage('timetable.dayClasses', { day: fullName, count })}
              className={styles.dayTab}
              onClick={() => setChosenDay(day)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              <span>{formatMessage(DAY_LABEL_KEYS[day - 1])}</span>
              <span className={styles.dayTabCount}>{count}</span>
            </button>
          );
        })}
      </div>

      <div
        className={styles.dayPanel}
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${activeDay}`}
      >
        {dayPairs.length === 0 && (
          <p className={styles.dayEmpty}>{formatMessage('timetable.dayEmpty')}</p>
        )}
        {dayPairs.map((pair) => {
          const schedule = PAIR_SCHEDULE[pair];

          return (
            <section key={pair} className={styles.agendaRow}>
              <div className={styles.agendaTime}>
                <strong>{formatMessage('schedule.pairNumber', { pair })}</strong>
                <span>
                  {schedule.start}–{schedule.end}
                </span>
              </div>
              <div className={styles.slotStack}>
                {slots.get(`${activeDay}-${pair}`)?.map((event) => (
                  <ScheduleEventCard
                    key={event.id}
                    event={event}
                    weekday={activeDay}
                    academicGroups={academicGroups}
                    onAdjust={onAdjust}
                    isDimmed={Boolean(highlightTeacherId) && event.teacherId !== highlightTeacherId}
                    isUndesirable={
                      getSlotPreference(preferences, event.teacherId, `${activeDay}-${pair}`) ===
                      SLOT_PREFERENCE.UNDESIRABLE
                    }
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
