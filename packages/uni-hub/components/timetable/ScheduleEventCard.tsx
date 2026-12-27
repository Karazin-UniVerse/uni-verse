import React from 'react';
import { ExternalLink, SlidersHorizontal } from 'lucide-react';
import { Button, Tag } from '@una';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
import { isSafeMeetingUrl } from '@core/utils/timetable/ics';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { getTargetBadges, getTeachingTypeKey, getTeachingTypeLabel } from './helpers';
import type { PreviewEvent } from './SchedulePreview.types';
import styles from './SchedulePreview.module.scss';

type ScheduleEventCardProps = {
  event: PreviewEvent;
  weekday: number;
  academicGroups: AcademicGroupResponse[];
  streams: AcademicStreamResponse[];
  onAdjust?: (event: PreviewEvent, weekday: number) => void;
  isDimmed?: boolean;
  isUndesirable?: boolean;
};

export const ScheduleEventCard: React.FC<ScheduleEventCardProps> = ({
  event,
  weekday,
  academicGroups,
  streams,
  onAdjust,
  isDimmed = false,
  isUndesirable = false,
}) => {
  const { formatMessage } = useLanguage();
  const typeKey = getTeachingTypeKey(event.teachingType);
  const targetBadges = getTargetBadges({ event, academicGroups, streams, formatMessage });
  const meetingUrl = isSafeMeetingUrl(event.meetingUrl) ? event.meetingUrl : null;

  return (
    <div
      className={`${styles.eventCard} ${styles[typeKey]} ${isDimmed ? styles.dimmed : ''} ${
        isUndesirable ? styles.undesirable : ''
      }`}
    >
      <div className={styles.eventHeader}>
        <span className={styles.typeLabel}>
          {getTeachingTypeLabel(event.teachingType, formatMessage)}
        </span>
        {onAdjust && (
          <Button
            type="button"
            variant="secondary"
            size="small"
            onClick={() => onAdjust(event, weekday)}
            aria-label={formatMessage('timetable.adjustSlotFor', {
              title: event.disciplineTitle,
              pair: event.pair,
            })}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
          </Button>
        )}
      </div>
      <strong className={styles.eventTitle}>{event.disciplineTitle}</strong>
      {isUndesirable && (
        <span className={styles.warning}>{formatMessage('timetable.slotUndesirableWarning')}</span>
      )}
      {(targetBadges.length > 0 || event.isSaturdayOnly) && (
        <div className={styles.eventBadges}>
          {targetBadges.map((badge, index) => (
            <Tag
              key={`${index}-${badge}`}
              size="small"
              tone="neutral"
              className={styles.eventBadge}
            >
              {badge}
            </Tag>
          ))}
          {event.isSaturdayOnly && (
            <Tag size="small" tone="warning" className={styles.eventBadge}>
              {formatMessage('timetable.saturdayOnly')}
            </Tag>
          )}
        </div>
      )}
      {event.teacherName && <div className={styles.eventMeta}>{event.teacherName}</div>}
      {meetingUrl && (
        <a
          href={meetingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.onlineLink}
        >
          <ExternalLink size={12} aria-hidden="true" /> {formatMessage('timetable.onlineLink')}
          <span className={styles.visuallyHidden}>: {event.disciplineTitle}</span>
        </a>
      )}
    </div>
  );
};
