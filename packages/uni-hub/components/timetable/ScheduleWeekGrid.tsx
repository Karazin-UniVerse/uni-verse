import React from 'react';
import { PAIR_SCHEDULE } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import { DAY_LABEL_KEYS, getPreviewEventFlags, getSlotPreference, PREVIEW_DAYS } from './helpers';
import { ScheduleEventCard } from './ScheduleEventCard';
import { getPreferenceStateKey } from './slot-preferences';
import type { ScheduleViewProps } from './SchedulePreview.types';
import styles from './SchedulePreview.module.scss';

export const ScheduleWeekGrid: React.FC<ScheduleViewProps> = ({
  slots,
  academicGroups,
  preferences,
  onAdjust,
  highlightTeacherId,
}) => {
  const { formatMessage } = useLanguage();

  return (
    <section
      className={styles.weekGrid}
      aria-label={formatMessage('timetable.previewTitle')}
      // The grid scrolls sideways, so keyboard users must be able to focus it.
      tabIndex={0}
    >
      <table>
        <caption className={styles.visuallyHidden}>
          {formatMessage('timetable.previewTitle')}
        </caption>
        <thead>
          <tr>
            <th scope="col">{formatMessage('timetable.pairHeader')}</th>
            {PREVIEW_DAYS.map((day) => (
              <th key={day} scope="col">
                {formatMessage(DAY_LABEL_KEYS[day - 1])}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PAIR_NUMBERS.map((pair) => {
            const schedule = PAIR_SCHEDULE[pair];

            return (
              <tr key={pair}>
                <th scope="row" className={styles.pairTimeCell}>
                  <strong>{formatMessage('schedule.pairNumber', { pair })}</strong>
                  <span>
                    {schedule.start}–{schedule.end}
                  </span>
                </th>
                {PREVIEW_DAYS.map((day) => {
                  const slotKey = `${day}-${pair}`;
                  const slotEvents = slots.get(slotKey) ?? [];
                  const tone = getSlotPreference(preferences, highlightTeacherId, slotKey);

                  return (
                    <td
                      key={day}
                      data-preference={tone?.toLowerCase()}
                      className={`${styles.gridCell} ${tone ? styles[tone.toLowerCase()] : ''}`}
                    >
                      {tone && (
                        <span className={styles.visuallyHidden}>
                          {formatMessage(getPreferenceStateKey(tone))}
                        </span>
                      )}
                      {slotEvents.length > 0 && (
                        <div className={styles.slotStack}>
                          {slotEvents.map((event) => (
                            <ScheduleEventCard
                              key={event.id}
                              event={event}
                              weekday={day}
                              academicGroups={academicGroups}
                              onAdjust={onAdjust}
                              {...getPreviewEventFlags({
                                event,
                                slotKey,
                                preferences,
                                highlightTeacherId,
                              })}
                            />
                          ))}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
};
