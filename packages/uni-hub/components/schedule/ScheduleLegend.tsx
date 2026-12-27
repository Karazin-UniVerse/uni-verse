import React from 'react';
import type { ScheduleEventType } from '@core/types';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import styles from './ScheduleView.module.scss';

const LEGEND_TYPES: ScheduleEventType[] = ['lecture', 'practice', 'lab', 'seminar', 'exam'];

type ScheduleLegendProps = {
  getTypeName: (type: ScheduleEventType) => string;
};

export const ScheduleLegend: React.FC<ScheduleLegendProps> = ({ getTypeName }) => {
  const { formatMessage } = useLanguage();

  return (
    <ul className={styles.legend} aria-label={formatMessage('schedule.legend')}>
      {LEGEND_TYPES.map((type) => (
        <li key={type}>
          <span className={`${styles.dot} ${styles[type]}`} aria-hidden="true" />
          {getTypeName(type)}
        </li>
      ))}
    </ul>
  );
};
