import React from 'react';
import type { SlotPreferenceItem } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { countSlotPreferences } from './slot-preferences';
import styles from './TeacherSlotPreferences.module.scss';

type SlotPreferenceLegendProps = {
  slots: SlotPreferenceItem[];
  isMobile: boolean;
};

/** Legend of slot preference states paired with live counts and desktop cycle hint. */
export const SlotPreferenceLegend: React.FC<SlotPreferenceLegendProps> = ({ slots, isMobile }) => {
  const { formatMessage } = useLanguage();
  const { preferred, undesirable } = countSlotPreferences(slots);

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
          <span>
            {formatMessage('preferences.cycleHintWithCount', { count: preferred + undesirable })}
          </span>
        )}
        <span>
          {formatMessage('preferences.summary', {
            preferred,
            undesirable,
          })}
        </span>
      </div>
    </div>
  );
};
