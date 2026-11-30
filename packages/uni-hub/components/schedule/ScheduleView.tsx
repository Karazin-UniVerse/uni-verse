'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { ROLE } from '@core/constants/roles';
import { Button } from '@una';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useMySchedule } from '@uni-hub/hooks/useMySchedule';
import { useToday } from '@uni-hub/hooks/useToday';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { toLocalDateKey } from '@uni-hub/utils/gamification';
import { RescheduleRequests } from '../timetable/RescheduleRequests';
import { TeacherSlotPreferences } from '../timetable/TeacherSlotPreferences';
import {
  exportToICS,
  getMonthGridDays,
  getScheduleTypeLabelKey,
  getScheduleWeekdays,
  indexScheduleEvents,
} from './helpers';
import { ScheduleDialogs } from './ScheduleDialogs';
import { ScheduleLegend } from './ScheduleLegend';
import { ScheduleToolbar } from './ScheduleToolbar';
import { ScheduleViewBody } from './ScheduleViewBody';
import { useEventReschedule } from './useEventReschedule';
import { useMeetingUrlEditor } from './useMeetingUrlEditor';
import { useScheduleSubscription } from './useScheduleSubscription';
import styles from './ScheduleView.module.scss';

import type { ScheduleEvent, ScheduleViewMode, ScheduleViewProps } from './ScheduleView.types';

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  events: propEvents,
  isTeacher: propIsTeacher,
}) => {
  const isMobile = useMediaQuery('less', BREAKPOINTS.md);
  const { localeTag, formatMessage } = useLanguage();
  const { roles } = useCurrentUser();
  const today = useToday();
  const isAdmin = roles.includes(ROLE.ADMIN);
  const isInstructor = roles.includes(ROLE.INSTRUCTOR);
  const isTeacher = propIsTeacher ?? (isInstructor || isAdmin);
  const {
    events: fetchedEvents,
    isError: scheduleFailed,
    isLoading: scheduleLoading,
    refetch,
  } = useMySchedule({ enabled: !propEvents });
  const events = propEvents ?? fetchedEvents;
  const [selectedViewMode, setSelectedViewMode] = useState<ScheduleViewMode | null>(null);
  const viewMode = selectedViewMode ?? (isMobile ? 'day' : 'month');
  const [chosenDate, setChosenDate] = useState<Date | null>(null);
  const selectedDate = chosenDate ?? today;

  const subscription = useScheduleSubscription();
  const meetingEditor = useMeetingUrlEditor();
  const { closeEditor, openEditor } = meetingEditor;
  const reschedule = useEventReschedule({
    isAdmin,
    canReschedule: isAdmin || isInstructor,
    onNavigateDate: setChosenDate,
  });
  const { startReschedule } = reschedule;

  const getTypeName = useCallback(
    (type: string): string => formatMessage(getScheduleTypeLabelKey(type)),
    [formatMessage],
  );
  const weekdays = useMemo(() => getScheduleWeekdays(localeTag), [localeTag]);
  const eventsByDate = useMemo(() => indexScheduleEvents(events), [events]);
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
  const handleStartReschedule = useCallback(
    (event: ScheduleEvent): void => {
      closeEditor();
      startReschedule(event);
    },
    [closeEditor, startReschedule],
  );
  const hasLoadError = !propEvents && scheduleFailed;

  return (
    <div className={styles.root}>
      {hasLoadError && events.length > 0 && (
        <div className={styles.errorBanner} role="alert">
          <span>{formatMessage('schedule.loadError')}</span>
          <Button type="button" variant="secondary" size="small" onClick={() => void refetch()}>
            {formatMessage('common.error.retry')}
          </Button>
        </div>
      )}
      {(isAdmin || isInstructor) && <RescheduleRequests isAdmin={isAdmin} />}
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
          hasLoadError={hasLoadError}
          isLoading={!propEvents && scheduleLoading}
          hasEvents={events.length > 0}
          isCompact={isMobile}
          locale={localeTag}
          weekdays={weekdays}
          monthDays={monthDays}
          onRetry={() => void refetch()}
          onSelectDate={setChosenDate}
          onSelectDayMode={handleSelectDayMode}
          getEventsForDate={getEventsForDate}
          getTypeName={getTypeName}
          isTeacher={isTeacher}
          onEditMeetingUrl={isTeacher ? openEditor : undefined}
        />
      </div>

      <ScheduleDialogs
        locale={localeTag}
        subscription={subscription}
        meetingEditor={meetingEditor}
        reschedule={reschedule}
        onStartReschedule={isAdmin || isInstructor ? handleStartReschedule : undefined}
      />
    </div>
  );
};
