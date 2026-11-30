import React from 'react';
import { Button } from '@una';
import {
  MAX_RESCHEDULE_REASON_LENGTH,
  RESCHEDULE_REQUEST_STATUS,
  RESCHEDULE_SCOPE,
  type RescheduleRequestStatus,
} from '@core/constants/timetable';
import type { RescheduleRequestResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import styles from './RescheduleRequests.module.scss';

const REQUEST_STATUS_KEYS: Readonly<Record<RescheduleRequestStatus, TranslationKey>> = {
  [RESCHEDULE_REQUEST_STATUS.PENDING]: 'schedule.requestStatus.PENDING',
  [RESCHEDULE_REQUEST_STATUS.APPROVED]: 'schedule.requestStatus.APPROVED',
  [RESCHEDULE_REQUEST_STATUS.REJECTED]: 'schedule.requestStatus.REJECTED',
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
  const { formatMessage } = useLanguage();

  return (
    <article className={styles.card}>
      <h4>{request.disciplineTitle}</h4>
      <p>{request.requesterName}</p>
      <p>{formatMessage(REQUEST_STATUS_KEYS[request.status])}</p>
      <p>
        {formatMessage(
          request.scope === RESCHEDULE_SCOPE.ONCE ? 'schedule.scopeOnce' : 'schedule.scopeSeries',
        )}
      </p>
      <p>{request.reason}</p>
      <ul>
        {request.changes.map((change) => (
          <li key={change.eventId}>
            {formatMessage('schedule.occurrenceChange', {
              oldDate: change.oldDate,
              oldPair: change.oldPair,
              newDate: change.newDate,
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
            disabled={isDecisionPending || !explanation.trim()}
            onClick={() => onReject(request.id, explanation)}
          >
            {formatMessage('schedule.rejectRequest')}
          </Button>
        </div>
      )}
    </article>
  );
};
