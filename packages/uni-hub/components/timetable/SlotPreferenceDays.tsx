import React, { useId, useState } from 'react';
import {
  PAIR_SCHEDULE,
  SLOT_PREFERENCE,
  TIMETABLE_WEEKDAY,
  type SlotPreference,
} from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { handleRovingKeyDown } from '@uni-hub/utils/rovingFocus';
import { PAIR_NUMBERS } from '@uni-hub/utils/timetable';
import {
  findSlotPreference,
  getDayMarks,
  getPreferenceStateKey,
  PREFERENCE_TONE_CLASS,
} from './slot-preferences';
import type { SlotPreferenceViewProps } from './TeacherSlotPreferences.types';
import styles from './TeacherSlotPreferences.module.scss';

const CHOICES: Array<SlotPreference | undefined> = [
  SLOT_PREFERENCE.PREFERRED,
  undefined,
  SLOT_PREFERENCE.UNDESIRABLE,
];

/** One day at a time with an explicit choice per pair, for phones. */
export const SlotPreferenceDays: React.FC<SlotPreferenceViewProps> = ({
  slots,
  weekdays,
  disabled,
  onChange,
}) => {
  const { formatMessage } = useLanguage();
  const baseId = useId();
  const [weekday, setWeekday] = useState<number>(TIMETABLE_WEEKDAY.MONDAY);

  return (
    <div className={styles.days}>
      <div
        className={styles.dayTabs}
        role="tablist"
        aria-label={formatMessage('preferences.title')}
      >
        {weekdays.map((dayName, index) => {
          const dayNumber = index + 1;
          const isSelected = weekday === dayNumber;
          const marks = getDayMarks(slots, dayNumber);

          return (
            <button
              key={dayNumber}
              type="button"
              role="tab"
              id={`${baseId}-tab-${dayNumber}`}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel`}
              tabIndex={isSelected ? 0 : -1}
              className={styles.dayTab}
              onClick={() => setWeekday(dayNumber)}
              onKeyDown={(event) =>
                handleRovingKeyDown({
                  event,
                  currentIndex: index,
                  count: weekdays.length,
                  onMove: (targetIndex) => setWeekday(targetIndex + 1),
                })
              }
            >
              {dayName}
              <span className={styles.dayMarks} aria-hidden="true">
                {marks.map((preference) => (
                  <span
                    key={preference}
                    className={`${styles.dayMark} ${
                      preference === SLOT_PREFERENCE.UNDESIRABLE ? styles.dayMarkUndesirable : ''
                    }`}
                  />
                ))}
              </span>
              {marks.length > 0 && (
                <span className={styles.visuallyHidden}>
                  {marks
                    .map((preference) => formatMessage(getPreferenceStateKey(preference)))
                    .join(', ')}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${weekday}`}
        className={styles.dayPairs}
      >
        {PAIR_NUMBERS.map((pair) => {
          const time = PAIR_SCHEDULE[pair];
          const current = findSlotPreference(slots, weekday, pair);

          return (
            <div key={pair} className={styles.dayPair}>
              <span className={styles.dayPairTime}>
                <strong>{formatMessage('schedule.pairNumber', { pair })}</strong>
                <span>
                  {time.start}–{time.end}
                </span>
              </span>
              <div
                className={styles.choices}
                role="radiogroup"
                aria-label={formatMessage('preferences.dayPairLabel', {
                  day: weekdays[weekday - 1] ?? '',
                  pair,
                })}
              >
                {CHOICES.map((preference, choiceIndex) => {
                  const isChecked = current === preference;
                  const toneClass =
                    isChecked && preference ? PREFERENCE_TONE_CLASS[preference] : '';

                  return (
                    <button
                      key={preference ?? 'neutral'}
                      type="button"
                      role="radio"
                      aria-checked={isChecked}
                      tabIndex={isChecked ? 0 : -1}
                      disabled={disabled}
                      className={`${styles.choice} ${toneClass}`}
                      onClick={() => onChange(weekday, pair, preference)}
                      onKeyDown={(event) =>
                        handleRovingKeyDown({
                          event,
                          currentIndex: choiceIndex,
                          count: CHOICES.length,
                          onMove: (targetIndex) => onChange(weekday, pair, CHOICES[targetIndex]),
                        })
                      }
                    >
                      {formatMessage(getPreferenceStateKey(preference))}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
