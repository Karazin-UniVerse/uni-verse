import React, { useId } from 'react';
import { Mail, MessageSquare, Send, Pencil, Users, Trash2 } from 'lucide-react';
import { BackButton } from '../BackButton';
import { Button } from '../../una/Button';
import { Tag } from '../../una/Tag';
import type { OpportunityDetailProps } from './OpportunityDetail.types';
import styles from './OpportunityDetail.module.scss';

function getCandidateFooterButton({
  isOwner,
  canApply,
  onOpenApply,
  applyText,
  applyDisabledText,
  applyDisabled,
  applyDescribedBy,
  acceptsApplications,
  applicationsClosedText,
}: Pick<
  OpportunityDetailProps,
  | 'isOwner'
  | 'canApply'
  | 'onOpenApply'
  | 'applyText'
  | 'applyDisabledText'
  | 'applyDisabled'
  | 'acceptsApplications'
  | 'applicationsClosedText'
> & { applyDescribedBy?: string }): React.ReactNode {
  if (isOwner) {
    return null;
  }

  if (applyDisabledText) {
    return (
      <Button variant="secondary" disabled>
        {applyDisabledText}
      </Button>
    );
  }

  if (canApply && onOpenApply) {
    return (
      <Button
        variant="primary"
        onClick={onOpenApply}
        disabled={applyDisabled}
        aria-describedby={applyDescribedBy}
      >
        {applyText}
      </Button>
    );
  }

  if (acceptsApplications === false && applicationsClosedText) {
    return (
      <Button variant="secondary" disabled>
        {applicationsClosedText}
      </Button>
    );
  }

  return null;
}

export const OpportunityDetail: React.FC<OpportunityDetailProps> = ({
  onBack,
  backText,
  title,
  paymentTagText,
  statusBadge,
  lifecycleTagText,
  tags,
  organizerLabel,
  organizerName,
  publishedDateText,
  descriptionTitle,
  descriptionText,
  contactLabel,
  contactValue,
  emailLabel,
  emailValue,
  onSendToReview,
  sendToReviewText,
  sendToReviewHint,
  onEdit,
  editText,
  moderationComment,
  moderationCommentTitle,
  manageTitle,
  applicationsClosedText,
  applyDisabledText,
  applyNotice,
  applyText,
  onOpenApply,
  onOpenApplicants,
  viewApplicantsText,
  onDelete,
  deleteText,
  headerAction,
  className,
  applyDisabled = false,
  canDelete = false,
  sendToReviewDisabled = false,
  acceptsApplications = true,
  paymentTone = 'neutral',
  isOwner = false,
  canEdit = false,
  canSendToReview = false,
  canApply = false,
}) => {
  const reviewHintId = useId();
  const applyNoticeId = useId();
  const footerButton = getCandidateFooterButton({
    isOwner,
    canApply,
    onOpenApply,
    applyText,
    applyDisabledText,
    applyDisabled,
    applyDescribedBy: applyNotice ? applyNoticeId : undefined,
    acceptsApplications,
    applicationsClosedText,
  });

  return (
    <div className={className}>
      <div className={styles.stack}>
        <div className={styles.topBar}>
          <BackButton label={backText} onClick={onBack} />
          {headerAction}
        </div>

        <h3 className={styles.title}>{title}</h3>

        <div className={styles.tagsRow}>
          {paymentTagText && (
            <Tag tone={paymentTone} size="medium" className={styles.paymentTag}>
              {paymentTagText}
            </Tag>
          )}
          {statusBadge}
          {lifecycleTagText && (
            <Tag tone="info" size="medium">
              {lifecycleTagText}
            </Tag>
          )}
          {tags?.map((tag) => (
            <Tag key={tag} tone="neutral" size="medium">
              {tag}
            </Tag>
          ))}
        </div>

        {(organizerName || publishedDateText) && (
          <div className={styles.metaRow}>
            {organizerName && (
              <span>
                {organizerLabel} <strong>{organizerName}</strong>
              </span>
            )}
            {organizerName && publishedDateText && <span className={styles.metaDot}>•</span>}
            {publishedDateText && <span>{publishedDateText}</span>}
          </div>
        )}

        {isOwner && moderationComment && (
          <div className={styles.moderationFeedbackBox}>
            {moderationCommentTitle && (
              <div className={styles.moderationFeedbackTitle}>{moderationCommentTitle}</div>
            )}
            <div className={styles.moderationFeedbackText}>{moderationComment}</div>
          </div>
        )}

        {descriptionText && (
          <div className={styles.detailSection}>
            <div className={styles.detailSectionTitle}>{descriptionTitle}</div>
            <div className={styles.detailSectionText}>{descriptionText}</div>
          </div>
        )}

        {emailValue && (
          <div className={styles.contactRow}>
            <Mail size={16} className={styles.contactIcon} />
            <span>
              {emailLabel} <strong>{emailValue}</strong>
            </span>
          </div>
        )}

        {contactValue && (
          <div className={styles.contactRow}>
            <MessageSquare size={16} className={styles.contactIcon} />
            <span>
              {contactLabel} <strong>{contactValue}</strong>
            </span>
          </div>
        )}

        {/* Author Management Panel */}
        {isOwner && (
          <div className={styles.authorControlPanel}>
            <div className={styles.manageTitle}>{manageTitle}</div>

            <div className={styles.controlsRow}>
              <div className={styles.actionButtons}>
                {onOpenApplicants && viewApplicantsText && (
                  <Button variant="secondary" onClick={onOpenApplicants}>
                    <Users size={14} className={styles.btnIcon} />
                    {viewApplicantsText}
                  </Button>
                )}

                {canEdit && onEdit && (
                  <Button variant="secondary" onClick={onEdit}>
                    <Pencil size={14} className={styles.btnIcon} />
                    {editText}
                  </Button>
                )}

                {canSendToReview && onSendToReview && (
                  <Button
                    variant="primary"
                    onClick={onSendToReview}
                    disabled={sendToReviewDisabled}
                    aria-describedby={sendToReviewHint ? reviewHintId : undefined}
                  >
                    <Send size={14} className={styles.btnIcon} />
                    {sendToReviewText}
                  </Button>
                )}

                {canDelete && onDelete && (
                  <Button variant="secondary" onClick={onDelete}>
                    <Trash2 size={14} className={styles.btnIcon} />
                    {deleteText}
                  </Button>
                )}
              </div>
            </div>

            {sendToReviewHint && (
              <p id={reviewHintId} className={styles.reviewHint}>
                {sendToReviewHint}
              </p>
            )}
          </div>
        )}

        {!isOwner && applyNotice && <div id={applyNoticeId}>{applyNotice}</div>}
        {footerButton && <div className={styles.footer}>{footerButton}</div>}
      </div>
    </div>
  );
};

export default OpportunityDetail;
