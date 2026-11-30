import React from 'react';
import { PAIR_SCHEDULE, SLOT_PREFERENCE, type SlotPreference } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { findSlotPreference, getNextSlotPreference, getPreferenceStateKey } from './helpers';
import type { SlotPreferenceViewProps } from './TeacherSlotPreferences.types';
import styles from './TeacherSlotPreferences.module.scss';

const PREFERENCE_TONE_CLASS: Readonly<Record<SlotPreference, string>> = {
  [SLOT_PREFERENCE.PREFERRED]: styles.preferred,
  [SLOT_PREFERENCE.UNDESIRABLE]: styles.undesirable,
};

/** Whole week at once: every click moves a slot to the next preference. */
export const SlotPreferenceGrid: React.FC<SlotPreferenceViewProps> = ({
  slots,
  weekdays,
  disabled,
  onChange,
}) => {
  const { formatMessage } = useLanguage();

  return (
    <div
      className={styles.scrollContainer}
      role="region"
      tabIndex={0}
      aria-label={formatMessage('preferences.title')}
    >
      <table className={styles.gridTable}>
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
          {Object.entries(PAIR_SCHEDULE).map(([pairString, time]) => {
            const pair = Number(pairString);

            return (
              <tr key={pair}>
                <th scope="row" className={styles.pairHeader}>
                  <span className={styles.pairNumber}>
                    {formatMessage('schedule.pairNumber', { pair })}
                  </span>
                  <span className={styles.pairTime}>{time.start}</span>
                </th>
                {weekdays.map((dayName, dayIndex) => {
                  const weekday = dayIndex + 1;
                  const preference = findSlotPreference(slots, weekday, pair);
                  const stateLabel = formatMessage(getPreferenceStateKey(preference));
                  const toneClass = preference ? PREFERENCE_TONE_CLASS[preference] : '';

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
                        onClick={() => onChange(weekday, pair, getNextSlotPreference(preference))}
                      >
                        <span>{stateLabel}</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
