import React, { useState } from 'react';
import { PAIR_SCHEDULE } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import {
  findSlotPreference,
  getNextSlotPreference,
  getPreferenceStateKey,
  PREFERENCE_TONE_CLASS,
} from './slot-preferences';
import type { SlotPreferenceViewProps } from './TeacherSlotPreferences.types';
import styles from './TeacherSlotPreferences.module.scss';

/** Whole week at once: every click moves a slot to the next preference. */
export const SlotPreferenceGrid: React.FC<SlotPreferenceViewProps> = ({
  slots,
  weekdays,
  disabled,
  onChange,
}) => {
  const { formatMessage } = useLanguage();
  const [announcement, setAnnouncement] = useState('');
  const title = formatMessage('preferences.title');

  return (
    <section className={styles.scrollContainer} aria-label={title}>
      <table className={styles.gridTable} aria-label={title}>
        <thead>
          <tr>
            <th scope="col" className={styles.pairHeader}>
              {formatMessage('timetable.pairHeader')}
            </th>
            {weekdays.map((dayName, dayIndex) => (
              <th key={dayIndex + 1} scope="col" className={styles.dayHeader}>
                {dayName}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PAIR_NUMBERS.map((pair) => (
            <tr key={pair}>
              <th scope="row" className={styles.pairHeader}>
                <span className={styles.pairNumber}>
                  {formatMessage('schedule.pairNumber', { pair })}
                </span>
                <span className={styles.pairTime}>{PAIR_SCHEDULE[pair].start}</span>
              </th>
              {weekdays.map((dayName, dayIndex) => {
                const weekday = dayIndex + 1;
                const preference = findSlotPreference(slots, weekday, pair);
                const stateLabel = formatMessage(getPreferenceStateKey(preference));
                const toneClass = preference ? PREFERENCE_TONE_CLASS[preference] : '';

                const handleClick = (): void => {
                  const next = getNextSlotPreference(preference);

                  onChange(weekday, pair, next);
                  setAnnouncement(
                    formatMessage('preferences.slotAriaLabel', {
                      day: dayName,
                      pair,
                      state: formatMessage(getPreferenceStateKey(next)),
                    }),
                  );
                };

                return (
                  <td key={weekday} className={styles.slotCell}>
                    <button
                      type="button"
                      className={`${styles.slotButton} ${toneClass}`}
                      disabled={disabled}
                      aria-label={formatMessage('preferences.slotAriaLabel', {
                        day: dayName,
                        pair,
                        state: stateLabel,
                      })}
                      onClick={handleClick}
                    >
                      {stateLabel}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status" className={styles.visuallyHidden}>
        {announcement}
      </p>
    </section>
  );
};
