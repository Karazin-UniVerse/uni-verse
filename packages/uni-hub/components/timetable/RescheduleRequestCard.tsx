import React from 'react';
import { Button, Tag, type TagTone } from '@una';
import {
  MAX_RESCHEDULE_REASON_LENGTH,
  RESCHEDULE_REQUEST_STATUS,
  RESCHEDULE_SCOPE,
  type RescheduleRequestStatus,
} from '@core/constants/timetable';
import type { RescheduleRequestResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import { formatDateLabel } from '@uni-hub/utils/timetable';
import styles from './RescheduleRequests.module.scss';

const REQUEST_STATUS_KEYS: Readonly<Record<RescheduleRequestStatus, TranslationKey>> = {
  [RESCHEDULE_REQUEST_STATUS.PENDING]: 'schedule.requestStatus.PENDING',
  [RESCHEDULE_REQUEST_STATUS.APPROVED]: 'schedule.requestStatus.APPROVED',
  [RESCHEDULE_REQUEST_STATUS.REJECTED]: 'schedule.requestStatus.REJECTED',
};

const REQUEST_STATUS_TONES: Readonly<Record<RescheduleRequestStatus, TagTone>> = {
  [RESCHEDULE_REQUEST_STATUS.PENDING]: 'warning',
  [RESCHEDULE_REQUEST_STATUS.APPROVED]: 'success',
  [RESCHEDULE_REQUEST_STATUS.REJECTED]: 'danger',
};

type RescheduleRequestCardProps = {
  request: RescheduleRequestResponse;
  isAdmin: boolean;
  explanation: string;
  isDecisionPending: boolean;
  onExplanationChange: (id: string, value: string) => void;
  onApprove: (id: string) => void;
  onReject: (id: string, explanation: string) => void;
};

/** Displays a single reschedule request and dean decision controls when pending. */
export const RescheduleRequestCard: React.FC<RescheduleRequestCardProps> = ({
  request,
  isAdmin,
  explanation,
  isDecisionPending,
  onExplanationChange,
  onApprove,
  onReject,
}) => {
  const { formatMessage, localeTag } = useLanguage();

  return (
    <article className={styles.card}>
      <h4>{request.disciplineTitle}</h4>
      <p>{request.requesterName}</p>
      <div className={styles.tags}>
        <Tag tone={REQUEST_STATUS_TONES[request.status]}>
          {formatMessage(REQUEST_STATUS_KEYS[request.status])}
        </Tag>
        <Tag tone="neutral">
          {formatMessage(
            request.scope === RESCHEDULE_SCOPE.ONCE ? 'schedule.scopeOnce' : 'schedule.scopeSeries',
          )}
        </Tag>
      </div>
      <p>{request.reason}</p>
      <ul>
        {request.changes.map((change) => (
          <li key={change.eventId}>
            {formatMessage('schedule.occurrenceChange', {
              oldDate: formatDateLabel(change.oldDate, localeTag),
              oldPair: change.oldPair,
              newDate: formatDateLabel(change.newDate, localeTag),
              newPair: change.newPair,
            })}
          </li>
        ))}
      </ul>
      {request.decisionExplanation && <p>{request.decisionExplanation}</p>}
      {isAdmin && request.status === RESCHEDULE_REQUEST_STATUS.PENDING && (
        <div className={styles.actions}>
          <Button type="button" disabled={isDecisionPending} onClick={() => onApprove(request.id)}>
            {formatMessage('schedule.approveRequest')}
          </Button>
          <div className={styles.rejectGroup}>
            <label>
              {formatMessage('schedule.rejectionExplanation')}
              <textarea
                maxLength={MAX_RESCHEDULE_REASON_LENGTH}
                value={explanation}
                disabled={isDecisionPending}
                onChange={(event) => onExplanationChange(request.id, event.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              disabled={isDecisionPending || !explanation.trim()}
              onClick={() => onReject(request.id, explanation)}
            >
              {formatMessage('schedule.rejectRequest')}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
};
