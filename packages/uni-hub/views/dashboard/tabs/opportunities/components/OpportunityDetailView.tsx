'use client';

import React from 'react';
import { OpportunityDetail, StatusBanner } from '@ui';
import { Button } from '@una';
import type { Opportunity } from '@core/types/opportunities';
import {
  MAX_APPLICATION_REAPPLIES,
  OPPORTUNITY_ERROR,
  OPPORTUNITY_STATUS,
} from '@core/constants/opportunities';
import { isRecruitmentPhase } from '@core/utils/opportunities';
import { useLanguage, type FormatMessage } from '@uni-hub/i18n/LanguageContext';
import { OpportunityStatusBadge } from './OpportunityStatusBadge';
import { OPPORTUNITY_LIFECYCLE_LABEL_KEYS } from '../constants';
import { getOpportunityTagLabel } from '../tags';
import styles from '../../OpportunitiesTab.module.scss';

export interface OpportunityDetailViewProps {
  onBack: () => void;
  opportunity: Opportunity;
  userId: string | null;
  onSendToReview: (id: string) => void;
  onOpenApply: () => void;
  onOpenApplicants?: () => void;
  onEdit?: (opportunity: Opportunity) => void;
  onDelete?: () => void;
  onRetryApplyCheck?: () => void;
  favoriteAction?: React.ReactNode;
  hasReachedReapplyLimit?: boolean;
  isApplyCheckPending?: boolean;
  isApplyCheckFailed?: boolean;
}

function getPaymentTagText(opportunity: Opportunity, formatMessage: FormatMessage): string {
  if (opportunity.paymentType !== 'PAID') {
    return formatMessage('opportunities.detailModal.unpaid');
  }

  const details =
    opportunity.paymentDetails || formatMessage('opportunities.detailModal.paidProvided');

  return formatMessage('opportunities.detailModal.paidWithDetails', { details });
}

function getLifecycleTagText(
  opportunity: Opportunity,
  formatMessage: FormatMessage,
): string | undefined {
  if (!opportunity.lifecycleState) {
    return undefined;
  }

  const key =
    OPPORTUNITY_LIFECYCLE_LABEL_KEYS[opportunity.lifecycleState] ??
    'opportunities.detailModal.phaseActive';
  const label = formatMessage(key);

  return `${formatMessage('opportunities.detailModal.phaseLabel')} ${label}`;
}

function canApplyOpportunity(opportunity: Opportunity, isOwner: boolean): boolean {
  if (isOwner || opportunity.status !== OPPORTUNITY_STATUS.PUBLISHED) {
    return false;
  }

  return (
    isRecruitmentPhase(opportunity.lifecycleState) && opportunity.acceptsApplications !== false
  );
}

function getOrganizerName(opportunity: Opportunity, formatMessage: FormatMessage): string {
  return (
    opportunity.owner?.name ||
    opportunity.owner?.email ||
    formatMessage('opportunities.detailModal.defaultOrganizer')
  );
}

export const OpportunityDetailView: React.FC<OpportunityDetailViewProps> = ({
  onBack,
  opportunity,
  userId,
  onSendToReview,
  onOpenApply,
  onOpenApplicants,
  onEdit,
  onDelete,
  onRetryApplyCheck,
  favoriteAction,
  hasReachedReapplyLimit = false,
  isApplyCheckPending = false,
  isApplyCheckFailed = false,
}) => {
  const { formatMessage, language } = useLanguage();

  const isOwner = userId === opportunity.ownerId;
  const canManageDraft =
    isOwner &&
    (opportunity.status === OPPORTUNITY_STATUS.DRAFT ||
      opportunity.status === OPPORTUNITY_STATUS.REQUIRES_CHANGES);
  const canEdit =
    canManageDraft || (isOwner && opportunity.status === OPPORTUNITY_STATUS.PUBLISHED);
  const canDelete = isOwner && opportunity.status === OPPORTUNITY_STATUS.DRAFT;
  const sendToReviewDisabled =
    opportunity.status === OPPORTUNITY_STATUS.REQUIRES_CHANGES && opportunity.canResubmit !== true;
  const sendToReviewHint = sendToReviewDisabled
    ? formatMessage('opportunities.errors.changesRequired')
    : undefined;
  const paymentTagText = getPaymentTagText(opportunity, formatMessage);
  const lifecycleTagText = getLifecycleTagText(opportunity, formatMessage);
  const organizerName = getOrganizerName(opportunity, formatMessage);
  const isEligibleToApply = canApplyOpportunity(opportunity, isOwner);
  const canApply = isEligibleToApply && !hasReachedReapplyLimit;
  const applyDisabled = isEligibleToApply && (isApplyCheckPending || isApplyCheckFailed);
  const applyDisabledText =
    isEligibleToApply && hasReachedReapplyLimit
      ? formatMessage(OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED, {
          limit: MAX_APPLICATION_REAPPLIES,
        })
      : undefined;
  const showApplyCheckError = isEligibleToApply && !hasReachedReapplyLimit && isApplyCheckFailed;
  const applyNotice = showApplyCheckError ? (
    <StatusBanner tone="warning">
      <div className={styles.applyCheckErrorContent}>
        <span>{formatMessage('opportunities.detailModal.eligibilityCheckError')}</span>
        {onRetryApplyCheck && (
          <Button type="button" variant="secondary" size="small" onClick={onRetryApplyCheck}>
            {formatMessage('common.error.retry')}
          </Button>
        )}
      </div>
    </StatusBanner>
  ) : undefined;
  const tagNames = opportunity.tags?.map((tag) => getOpportunityTagLabel(tag, formatMessage));

  return (
    <OpportunityDetail
      onBack={onBack}
      backText={formatMessage('opportunities.detail.back')}
      title={opportunity.title ?? formatMessage('opportunities.detailModal.defaultTitle')}
      paymentTagText={paymentTagText}
      paymentTone={opportunity.paymentType === 'PAID' ? 'success' : 'neutral'}
      statusBadge={<OpportunityStatusBadge status={opportunity.status} size="medium" />}
      lifecycleTagText={lifecycleTagText}
      tags={tagNames}
      organizerLabel={formatMessage('opportunities.detailModal.organizer')}
      organizerName={organizerName}
      publishedDateText={formatMessage('opportunities.detailModal.publishedOn', {
        date: new Date(opportunity.createdAt).toLocaleDateString(
          language === 'uk' ? 'uk-UA' : 'en-US',
        ),
      })}
      descriptionTitle={formatMessage('opportunities.detailModal.descTitle')}
      descriptionText={opportunity.description}
      contactLabel={formatMessage('opportunities.detailModal.contacts')}
      contactValue={opportunity.ownerContactInfo.trim()}
      emailLabel={formatMessage('opportunities.detailModal.email')}
      emailValue={opportunity.owner?.email}
      isOwner={isOwner}
      canEdit={canEdit}
      onEdit={onEdit ? () => onEdit(opportunity) : undefined}
      editText={formatMessage('opportunities.detailModal.edit')}
      canSendToReview={canManageDraft}
      onSendToReview={() => onSendToReview(opportunity.id)}
      sendToReviewDisabled={sendToReviewDisabled}
      sendToReviewHint={sendToReviewHint}
      sendToReviewText={formatMessage('opportunities.detailModal.sendToReview')}
      canDelete={canDelete}
      onDelete={onDelete}
      deleteText={formatMessage('opportunities.detailModal.delete')}
      onOpenApplicants={onOpenApplicants}
      viewApplicantsText={formatMessage('opportunities.card.applications')}
      moderationComment={isOwner ? opportunity.moderationComment : undefined}
      moderationCommentTitle={formatMessage('opportunities.detailModal.moderationFeedback')}
      manageTitle={formatMessage('opportunities.detailModal.manageTitle')}
      acceptsApplications={opportunity.acceptsApplications !== false}
      applicationsClosedText={formatMessage('opportunities.detailModal.applicationsClosed')}
      applyDisabledText={applyDisabledText}
      applyDisabled={applyDisabled}
      applyNotice={applyNotice}
      canApply={canApply}
      applyText={formatMessage('opportunities.detailModal.apply')}
      onOpenApply={onOpenApply}
      headerAction={favoriteAction}
    />
  );
};
