import React from 'react';
import { Button, Spinner } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { ScheduleDayView } from './ScheduleDayView';
import { ScheduleMonthView } from './ScheduleMonthView';
import { ScheduleWeekView } from './ScheduleWeekView';
import styles from './ScheduleView.module.scss';

import type { ScheduleEvent, ScheduleEventActions, ScheduleViewMode } from './ScheduleView.types';

type ScheduleViewBodyProps = ScheduleEventActions & {
  viewMode: ScheduleViewMode;
  selectedDate: Date | null;
  hasLoadError: boolean;
  isLoading: boolean;
  hasEvents: boolean;
  isCompact: boolean;
  locale: string;
  weekdays: string[];
  monthDays: Date[];
  onRetry: () => void;
  onSelectDate: (date: Date) => void;
  onSelectDayMode: () => void;
  getEventsForDate: (date: Date) => ScheduleEvent[];
};

export const ScheduleViewBody: React.FC<ScheduleViewBodyProps> = ({
  viewMode,
  selectedDate,
  hasLoadError,
  isLoading,
  hasEvents,
  isCompact,
  locale,
  weekdays,
  monthDays,
  onRetry,
  onSelectDate,
  onSelectDayMode,
  getEventsForDate,
  getTypeName,
  isTeacher,
  onEditMeetingUrl,
  onReschedule,
}) => {
  const { formatMessage } = useLanguage();

  if (hasLoadError && !hasEvents) {
    return (
      <div className={styles.loadState} role="alert">
        <p>{formatMessage('schedule.loadError')}</p>
        <Button type="button" variant="secondary" onClick={onRetry}>
          {formatMessage('common.error.retry')}
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={styles.loadState}>
        <Spinner tip={formatMessage('schedule.loading')} />
      </div>
    );
  }

  if (!selectedDate) {
    return null;
  }

  const sharedProps = {
    selectedDate,
    onSelectDate,
    getEventsForDate,
    locale,
    isCompact,
    getTypeName,
    isTeacher,
    onEditMeetingUrl,
    onReschedule,
  };

  if (viewMode === 'month') {
    return (
      <ScheduleMonthView
        {...sharedProps}
        onSelectDayMode={onSelectDayMode}
        weekdays={weekdays}
        monthDays={monthDays}
      />
    );
  }

  if (viewMode === 'week') {
    return <ScheduleWeekView {...sharedProps} />;
  }

  return <ScheduleDayView {...sharedProps} weekdays={weekdays} />;
};
