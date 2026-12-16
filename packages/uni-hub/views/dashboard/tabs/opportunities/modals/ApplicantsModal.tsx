'use client';

import React, { useId, useState } from 'react';
import { Button, Spinner, Empty, Modal } from '@una';
import type { OpportunityApplication } from '@core/types/opportunities';
import { OPPORTUNITY_APP_STATUS, type OpportunityAppStatus } from '@core/constants/opportunities';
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
  ) => void;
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

  // The parent can close the list without onClose (deep link, navigation); drop a pending confirmation with it.
  if (!open && (pendingDecision || decisionComment)) {
    setPendingDecision(null);
    setDecisionComment('');
  }

  const handleChangeStatus = (
    application: OpportunityApplication,
    status: OpportunityAppStatus,
  ): void => {
    if (status === OPPORTUNITY_APP_STATUS.UNDER_REVIEW) {
      onUpdateStatus(application, status);

      return;
    }

    setDecisionComment('');
    setPendingDecision({ application, status });
  };

  const handleCloseConfirm = (): void => {
    setPendingDecision(null);
    setDecisionComment('');
  };

  const handleConfirmDecision = (): void => {
    if (pendingDecision) {
      const trimmedComment = decisionComment.trim();

      if (trimmedComment) {
        onUpdateStatus(pendingDecision.application, pendingDecision.status, trimmedComment);
      } else {
        onUpdateStatus(pendingDecision.application, pendingDecision.status);
      }
    }

    setPendingDecision(null);
    setDecisionComment('');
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
        variant={isAccepting ? 'primary' : 'danger'}
      >
        <div className={styles.decisionCommentField}>
          <label htmlFor={commentId} className={styles.decisionCommentLabel}>
            {formatMessage('opportunities.confirm.commentLabel')}
          </label>
          <textarea
            id={commentId}
            rows={3}
            className={styles.decisionCommentTextarea}
            placeholder={formatMessage('opportunities.confirm.commentPlaceholder')}
            value={decisionComment}
            onChange={(event) => setDecisionComment(event.target.value)}
          />
        </div>
      </ConfirmModal>
    </>
  );
};
