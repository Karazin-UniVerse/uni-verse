import React, { useId, useRef, useState } from 'react';
import { PAIR_SCHEDULE, SLOT_PREFERENCE, type SlotPreference } from '@core/constants/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { findSlotPreference, getPreferenceStateKey, getRovingTargetIndex } from './helpers';
import type { SlotPreferenceViewProps } from './TeacherSlotPreferences.types';
import styles from './TeacherSlotPreferences.module.scss';

const CHOICES: Array<SlotPreference | undefined> = [
  SLOT_PREFERENCE.PREFERRED,
  undefined,
  SLOT_PREFERENCE.UNDESIRABLE,
];

const RADIO_DIRECTION_KEYS: Readonly<Record<string, string>> = {
  ArrowDown: 'ArrowRight',
  ArrowUp: 'ArrowLeft',
};

const PREFERENCE_TONE_CLASS: Readonly<Record<SlotPreference, string>> = {
  [SLOT_PREFERENCE.PREFERRED]: styles.preferred,
  [SLOT_PREFERENCE.UNDESIRABLE]: styles.undesirable,
};

/** One day at a time with an explicit choice per pair, for phones. */
export const SlotPreferenceDays: React.FC<SlotPreferenceViewProps> = ({
  slots,
  weekdays,
  disabled,
  onChange,
}) => {
  const { formatMessage } = useLanguage();
  const baseId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [weekday, setWeekday] = useState(1);

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void => {
    const targetIndex = getRovingTargetIndex(event.key, currentIndex, weekdays.length);

    if (targetIndex === null) {
      return;
    }

    event.preventDefault();
    setWeekday(targetIndex + 1);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[targetIndex]?.focus();
  };

  const handleChoiceKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    pair: number,
    currentIndex: number,
  ): void => {
    const normalizedKey = RADIO_DIRECTION_KEYS[event.key] ?? event.key;
    const targetIndex = getRovingTargetIndex(normalizedKey, currentIndex, CHOICES.length);

    if (targetIndex === null) {
      return;
    }

    event.preventDefault();

    if (!disabled) {
      onChange(weekday, pair, CHOICES[targetIndex]);
    }

    const group = event.currentTarget.closest('[role="radiogroup"]');

    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[targetIndex]?.focus();
  };

  return (
    <div className={styles.days}>
      <div
        ref={tabsRef}
        className={styles.dayTabs}
        role="tablist"
        aria-label={formatMessage('preferences.title')}
      >
        {weekdays.map((dayName, index) => {
          const dayNumber = index + 1;
          const isSelected = weekday === dayNumber;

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
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {dayName}
              <span className={styles.dayMarks} aria-hidden="true">
                {[SLOT_PREFERENCE.PREFERRED, SLOT_PREFERENCE.UNDESIRABLE]
                  .filter((preference) =>
                    slots.some(
                      (slot) => slot.weekday === dayNumber && slot.preference === preference,
                    ),
                  )
                  .map((preference) => (
                    <span
                      key={preference}
                      className={`${styles.dayMark} ${
                        preference === SLOT_PREFERENCE.UNDESIRABLE ? styles.dayMarkUndesirable : ''
                      }`}
                    />
                  ))}
              </span>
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
        {Object.entries(PAIR_SCHEDULE).map(([pairString, time]) => {
          const pair = Number(pairString);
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
                      onKeyDown={(event) => handleChoiceKeyDown(event, pair, choiceIndex)}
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
