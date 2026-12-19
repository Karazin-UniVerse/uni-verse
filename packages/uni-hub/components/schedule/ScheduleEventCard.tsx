import React from 'react';
import { CalendarClock, FileEdit, Video } from 'lucide-react';
import { isSafeMeetingUrl } from '@core/utils/timetable/ics';
import { Button } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import styles from './ScheduleView.module.scss';

import type { ScheduleEventCardProps } from './ScheduleView.types';

/** One class: type, title, who and where, plus the online link; dense cards fit a week grid cell. */
export const ScheduleEventCard: React.FC<ScheduleEventCardProps> = ({
  event,
  getTypeName,
  isTeacher,
  onEditMeetingUrl,
  onReschedule,
  isDense = false,
}) => {
  const { formatMessage } = useLanguage();
  const hasSafeMeetingUrl = isSafeMeetingUrl(event.meetingUrl);
  const canEditMeetingUrl = Boolean(isTeacher && onEditMeetingUrl && event.teachingAssignmentId);
  const canReschedule = Boolean(onReschedule && event.teachingAssignmentId);
  const place = event.location || (hasSafeMeetingUrl ? formatMessage('schedule.online') : '');
  const meta = (
    isDense ? [place] : [event.teacherName, event.groupCodes?.join(', '), place]
  ).filter(Boolean);
  const joinLabel = formatMessage('schedule.joinMeeting');

  return (
    <article className={`${styles.eventCard} ${styles[event.type]} ${isDense ? styles.dense : ''}`}>
      <div className={styles.eventHead}>
        <span className={styles.typeLabel}>{getTypeName(event.type)}</span>
      </div>
      <strong className={styles.eventTitle}>{event.title}</strong>
      {meta.length > 0 && <span className={styles.eventMeta}>{meta.join(' · ')}</span>}
      {(hasSafeMeetingUrl || canEditMeetingUrl || canReschedule) && (
        <div className={styles.meetingRow}>
          {hasSafeMeetingUrl && (
            <a
              href={event.meetingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.meetingLink}
              aria-label={
                isDense
                  ? formatMessage('schedule.joinMeetingFor', { title: event.title })
                  : undefined
              }
            >
              <Video size={14} aria-hidden="true" /> {!isDense && joinLabel}
            </a>
          )}
          {canEditMeetingUrl && onEditMeetingUrl && (
            <Button
              type="button"
              variant="secondary"
              size="small"
              onClick={() => onEditMeetingUrl(event)}
              aria-label={formatMessage('schedule.editMeetingUrlFor', { title: event.title })}
            >
              <FileEdit size={12} aria-hidden="true" />
            </Button>
          )}
          {canReschedule && onReschedule && (
            <Button
              type="button"
              variant="secondary"
              size="small"
              onClick={() => onReschedule(event)}
              aria-label={formatMessage('schedule.rescheduleEventFor', { title: event.title })}
            >
              <CalendarClock size={12} aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </article>
  );
};
