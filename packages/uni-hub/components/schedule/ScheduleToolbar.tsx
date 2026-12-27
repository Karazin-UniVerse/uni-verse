import React from 'react';
import { CalendarDays, Download } from 'lucide-react';
import { Button } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { handleRadioGroupKeyDown } from './helpers';
import styles from './ScheduleView.module.scss';

import type { ScheduleToolbarProps, ScheduleViewMode } from './ScheduleView.types';

const VIEW_MODES: readonly ScheduleViewMode[] = ['month', 'week', 'day'];

export const ScheduleToolbar: React.FC<ScheduleToolbarProps> = ({
  viewMode,
  onViewModeChange,
  onExportICS,
  onSubscribeCalendar,
}) => {
  const { formatMessage } = useLanguage();
  const modeOptions: ReadonlyArray<readonly [ScheduleViewMode, string]> = [
    ['month', formatMessage('schedule.modeMonth')],
    ['week', formatMessage('schedule.modeWeek')],
    ['day', formatMessage('schedule.modeDay')],
  ];

  return (
    <div className={styles.toolbar}>
      <div
        className={styles.viewSwitch}
        role="radiogroup"
        aria-label={formatMessage('schedule.viewModeAria')}
      >
        {modeOptions.map(([value, label], index) => {
          const isSelected = viewMode === value;

          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={styles.viewOption}
              onClick={() => onViewModeChange(value)}
              onKeyDown={(event) =>
                handleRadioGroupKeyDown({
                  event,
                  options: VIEW_MODES,
                  currentIndex: index,
                  onSelect: onViewModeChange,
                })
              }
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className={styles.toolbarButtons}>
        {onSubscribeCalendar && (
          <Button type="button" variant="secondary" onClick={onSubscribeCalendar}>
            <CalendarDays size={16} aria-hidden="true" />{' '}
            {formatMessage('schedule.subscribeCalendar')}
          </Button>
        )}
        <Button type="button" variant="primary" onClick={onExportICS}>
          <Download size={16} aria-hidden="true" /> {formatMessage('schedule.exportICal')}
        </Button>
      </div>
    </div>
  );
};
