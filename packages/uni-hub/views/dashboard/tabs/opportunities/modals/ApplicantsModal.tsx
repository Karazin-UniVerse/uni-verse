'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Button, Spinner, Empty, Modal } from '@una';
import type { OpportunityApplication } from '@core/types/opportunities';
import {
  OPPORTUNITY_APP_STATUS,
  OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH,
  type OpportunityAppStatus,
} from '@core/constants/opportunities';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { LoadErrorState } from '@uni-hub/components/common/LoadErrorState';
import { ConfirmModal } from '@ui';
import { ApplicantCard } from './ApplicantCard';
import styles from '../../OpportunitiesTab.module.scss';

export interface ApplicantsModalProps {
  open: boolean;
  onClose: () => void;
  applications: OpportunityApplication[];
  loading: boolean;
  isError: boolean;
  onRetry: () => void;
  onUpdateStatus: (
    application: OpportunityApplication,
    status: OpportunityAppStatus,
    comment?: string,
  ) => Promise<boolean>;
}

interface PendingDecision {
  application: OpportunityApplication;
  status: OpportunityAppStatus;
}

export const ApplicantsModal: React.FC<ApplicantsModalProps> = ({
  open,
  onClose,
  applications,
  loading,
  isError,
  onRetry,
  onUpdateStatus,
}) => {
  const { formatMessage } = useLanguage();
  const commentId = useId();
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Bumped on close/unmount so a response that arrives after the dialog was closed and reopened is ignored.
  const submissionSessionRef = useRef(0);

  useEffect(() => {
    return () => {
      submissionSessionRef.current += 1;
    };
  }, [open]);

  // The parent can close the list without onClose (deep link, navigation); drop a pending confirmation with it.
  if (!open && (pendingDecision || decisionComment || isSubmitting)) {
    setPendingDecision(null);
    setDecisionComment('');
    setIsSubmitting(false);
  }

  // Close the confirmation if the refreshed list shows a different status/reapplyCount or drops the application
  // (for example, after a 409 conflict), so the owner cannot retry against an application they have not read.
  const latestPendingApplication = pendingDecision
    ? applications.find((item) => item.id === pendingDecision.application.id)
    : undefined;
  const isPendingDecisionStale =
    pendingDecision !== null &&
    (!latestPendingApplication ||
      latestPendingApplication.status !== pendingDecision.application.status ||
      (latestPendingApplication.reapplyCount ?? 0) !==
        (pendingDecision.application.reapplyCount ?? 0));

  if (open && !isSubmitting && !loading && !isError && isPendingDecisionStale) {
    setPendingDecision(null);
    setDecisionComment('');
  }

  const handleChangeStatus = (
    application: OpportunityApplication,
    status: OpportunityAppStatus,
  ): void => {
    if (status === OPPORTUNITY_APP_STATUS.UNDER_REVIEW) {
      void onUpdateStatus(application, status);

      return;
    }

    setPendingDecision({ application, status });
  };

  const handleCloseConfirm = (): void => {
    if (isSubmitting) {
      return;
    }

    setPendingDecision(null);
    setDecisionComment('');
  };

  const handleConfirmDecision = async (): Promise<void> => {
    if (!pendingDecision || isSubmitting) {
      return;
    }

    const trimmedComment = decisionComment.trim();
    const session = submissionSessionRef.current;

    setIsSubmitting(true);

    try {
      const updated = trimmedComment
        ? await onUpdateStatus(pendingDecision.application, pendingDecision.status, trimmedComment)
        : await onUpdateStatus(pendingDecision.application, pendingDecision.status);

      if (session !== submissionSessionRef.current) {
        return;
      }

      if (updated) {
        setPendingDecision(null);
        setDecisionComment('');
      }
    } finally {
      if (session === submissionSessionRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const isAccepting = pendingDecision?.status === OPPORTUNITY_APP_STATUS.ACCEPTED;

  let content;

  if (loading) {
    content = (
      <div className={styles.loadingBox}>
        <Spinner size="large" />
      </div>
    );
  } else if (isError) {
    content = <LoadErrorState onRetry={onRetry} />;
  } else if (applications.length === 0) {
    content = <Empty description={formatMessage('opportunities.applicantsModal.empty')} />;
  } else {
    content = (
      <div className={styles.listStack}>
        {applications.map((application) => (
          <ApplicantCard
            key={application.id}
            application={application}
            onChangeStatus={handleChangeStatus}
          />
        ))}
      </div>
    );
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        closeOnClickOutside={pendingDecision === null}
        closeLabel={formatMessage('modal.close')}
        title={formatMessage('opportunities.applicantsModal.title', {
          count: applications.length,
        })}
        width={720}
      >
        <div className={styles.modalStack}>
          {content}

          <div className={styles.modalFooter}>
            <Button variant="secondary" onClick={onClose}>
              {formatMessage('opportunities.applicantsModal.close')}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={pendingDecision !== null}
        onClose={handleCloseConfirm}
        onConfirm={handleConfirmDecision}
        title={formatMessage(
          isAccepting ? 'opportunities.confirm.acceptTitle' : 'opportunities.confirm.rejectTitle',
        )}
        message={formatMessage(
          isAccepting ? 'opportunities.confirm.accept' : 'opportunities.confirm.reject',
        )}
        cancelLabel={formatMessage('common.cancel')}
        confirmLabel={formatMessage(
          isAccepting
            ? 'opportunities.confirm.acceptConfirm'
            : 'opportunities.confirm.rejectConfirm',
        )}
        closeLabel={formatMessage('modal.close')}
        loading={isSubmitting}
        variant={isAccepting ? 'primary' : 'danger'}
      >
        <div className={styles.decisionCommentField}>
          <label htmlFor={commentId} className={styles.decisionCommentLabel}>
            {formatMessage('opportunities.confirm.commentLabel')}
          </label>
          <textarea
            id={commentId}
            rows={3}
            maxLength={OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH}
            className={styles.decisionCommentTextarea}
            placeholder={formatMessage('opportunities.confirm.commentPlaceholder')}
            value={decisionComment}
            onChange={(event) => setDecisionComment(event.target.value)}
            disabled={isSubmitting}
          />
        </div>
      </ConfirmModal>
    </>
  );
};
