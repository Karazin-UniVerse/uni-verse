import React from 'react';
import { SLOT_PREFERENCE } from '@core/constants/timetable';
import type { SlotPreferenceItem } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import styles from './TeacherSlotPreferences.module.scss';

type SlotPreferenceLegendProps = {
  slots: SlotPreferenceItem[];
  isMobile: boolean;
};

/** Legend of slot preference states paired with live counts and desktop cycle hint. */
export const SlotPreferenceLegend: React.FC<SlotPreferenceLegendProps> = ({ slots, isMobile }) => {
  const { formatMessage } = useLanguage();
  const preferredCount = slots.filter(
    (slot) => slot.preference === SLOT_PREFERENCE.PREFERRED,
  ).length;
  const undesirableCount = slots.filter(
    (slot) => slot.preference === SLOT_PREFERENCE.UNDESIRABLE,
  ).length;
  const totalCount = preferredCount + undesirableCount;

  return (
    <div className={styles.legendRow}>
      <ul className={styles.legend} aria-label={formatMessage('preferences.legend')}>
        <li>
          <span className={`${styles.swatch} ${styles.preferred}`} aria-hidden="true" />
          {formatMessage('preferences.preferred')}
        </li>
        <li>
          <span className={styles.swatch} aria-hidden="true" />
          {formatMessage('preferences.neutral')}
        </li>
        <li>
          <span className={`${styles.swatch} ${styles.undesirable}`} aria-hidden="true" />
          {formatMessage('preferences.undesirable')}
        </li>
      </ul>
      <div className={styles.summaryText}>
        {!isMobile && (
          <span>{formatMessage('preferences.cycleHintWithCount', { count: totalCount })}</span>
        )}
        <span>
          {formatMessage('preferences.summary', {
            preferred: preferredCount,
            undesirable: undesirableCount,
          })}
        </span>
      </div>
    </div>
  );
};
