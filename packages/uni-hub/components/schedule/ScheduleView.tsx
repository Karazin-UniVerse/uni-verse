'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { MS_PER_MINUTE } from '@core/constants/date';
import { ROLE } from '@core/constants/roles';
import type { ScheduleEventType } from '@core/types';
import { Button } from '@una';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useMySchedule } from '@uni-hub/hooks/useMySchedule';
import { useNow } from '@uni-hub/hooks/useNow';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { toLocalDateKey } from '@uni-hub/utils/gamification';
import { getTeachingTypeLabelKey } from '@uni-hub/utils/timetable';
import { RescheduleRequests } from '../timetable/RescheduleRequests';
import { TeacherSlotPreferences } from '../timetable/TeacherSlotPreferences';
import {
  disableStartedReschedule,
  exportToICS,
  getMonthGridDays,
  getScheduleWeekdays,
  indexScheduleEvents,
  toTeachingDay,
} from './helpers';
import { ScheduleDialogs } from './ScheduleDialogs';
import { ScheduleLegend } from './ScheduleLegend';
import { ScheduleToolbar } from './ScheduleToolbar';
import { ScheduleViewBody } from './ScheduleViewBody';
import { useEventReschedule } from './useEventReschedule';
import { useMeetingUrlEditor } from './useMeetingUrlEditor';
import { useScheduleSubscription } from './useScheduleSubscription';
import { useScheduleToday } from './useScheduleToday';
import styles from './ScheduleView.module.scss';

import type { ScheduleEvent, ScheduleViewMode } from './ScheduleView.types';

export const ScheduleView: React.FC = () => {
  const isMobile = useMediaQuery('less', BREAKPOINTS.md);
  const { localeTag, formatMessage } = useLanguage();
  const { roles } = useCurrentUser();
  const today = useScheduleToday();
  const isAdmin = roles.includes(ROLE.ADMIN);
  const isInstructor = roles.includes(ROLE.INSTRUCTOR);
  const canManageSchedule = isInstructor || isAdmin;
  const { events, isError, isLoadFailed, isLoading, refetch } = useMySchedule();
  const [selectedViewMode, setSelectedViewMode] = useState<ScheduleViewMode | null>(null);
  const viewMode = selectedViewMode ?? (isMobile ? 'day' : 'month');
  const [chosenDate, setChosenDate] = useState<Date | null>(null);
  const selectedDate = useMemo(() => {
    const date = chosenDate ?? today;

    return date && toTeachingDay(date);
  }, [chosenDate, today]);
  const now = useNow(MS_PER_MINUTE);

  const subscription = useScheduleSubscription();
  const meetingEditor = useMeetingUrlEditor();
  const reschedule = useEventReschedule({ isAdmin, onNavigateDate: setChosenDate });

  const getTypeName = useCallback(
    (type: ScheduleEventType): string => formatMessage(getTeachingTypeLabelKey(type, 'short')),
    [formatMessage],
  );
  const weekdays = useMemo(() => getScheduleWeekdays(localeTag), [localeTag]);
  const eventsByDate = useMemo(
    () => indexScheduleEvents(disableStartedReschedule(events, now)),
    [events, now],
  );
  const getEventsForDate = useCallback(
    (date: Date): ScheduleEvent[] => eventsByDate.get(toLocalDateKey(date)) ?? [],
    [eventsByDate],
  );
  const monthDays = useMemo(
    () => (selectedDate ? getMonthGridDays(selectedDate) : []),
    [selectedDate],
  );
  const handleSelectDayMode = useCallback((): void => setSelectedViewMode('day'), []);
  const handleExportICS = useCallback((): void => exportToICS(events), [events]);

  return (
    <div className={styles.root}>
      {isError && !isLoadFailed && (
        <div className={styles.errorBanner} role="alert">
          <span>{formatMessage('schedule.loadError')}</span>
          <Button type="button" variant="secondary" size="small" onClick={() => void refetch()}>
            {formatMessage('common.error.retry')}
          </Button>
        </div>
      )}
      {canManageSchedule && <RescheduleRequests isAdmin={isAdmin} />}
      {isInstructor && <TeacherSlotPreferences />}

      <ScheduleToolbar
        viewMode={viewMode}
        onViewModeChange={setSelectedViewMode}
        onExportICS={handleExportICS}
        onSubscribeCalendar={subscription.openSubscribe}
      />
      <ScheduleLegend getTypeName={getTypeName} />

      <div className={styles.body}>
        <ScheduleViewBody
          viewMode={viewMode}
          selectedDate={selectedDate}
          isLoadFailed={isLoadFailed}
          isLoading={isLoading}
          isCompact={isMobile}
          locale={localeTag}
          weekdays={weekdays}
          monthDays={monthDays}
          onRetry={() => void refetch()}
          onSelectDate={setChosenDate}
          onSelectDayMode={handleSelectDayMode}
          getEventsForDate={getEventsForDate}
          getTypeName={getTypeName}
          onEditMeetingUrl={meetingEditor.openEditor}
          onReschedule={reschedule.startReschedule}
        />
      </div>

      <ScheduleDialogs
        locale={localeTag}
        subscription={subscription}
        meetingEditor={meetingEditor}
        reschedule={reschedule}
      />
    </div>
  );
};
