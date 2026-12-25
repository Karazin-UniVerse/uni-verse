import React from 'react';
import { Copy } from 'lucide-react';
import { Button, Modal, Spinner, TextInput } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import dialog from '../timetable/dialog.module.scss';

type ScheduleSubscribeDialogProps = {
  open: boolean;
  feedUrl: string;
  hasExistingToken: boolean;
  isCopied: boolean;
  isLoadingToken: boolean;
  isRotatingToken: boolean;
  error: string | null;
  onCopy: () => void;
  onRetry: () => void;
  onRotate: () => void;
  onClose: () => void;
};

export const ScheduleSubscribeDialog: React.FC<ScheduleSubscribeDialogProps> = ({
  open,
  feedUrl,
  hasExistingToken,
  isCopied,
  isLoadingToken,
  isRotatingToken,
  error,
  onCopy,
  onRetry,
  onRotate,
  onClose,
}) => {
  const { formatMessage } = useLanguage();

  let content: React.ReactNode;

  if (isLoadingToken || isRotatingToken) {
    content = <Spinner size="small" tip={formatMessage('schedule.loading')} />;
  } else if (error) {
    content = (
      <>
        <p className={dialog.alert} role="alert">
          {error}
        </p>
        <div>
          <Button type="button" variant="secondary" onClick={hasExistingToken ? onRotate : onRetry}>
            {formatMessage('common.error.retry')}
          </Button>
        </div>
      </>
    );
  } else if (hasExistingToken && !feedUrl) {
    content = (
      <>
        <p className={dialog.hint}>{formatMessage('schedule.existingSubscriptionNotice')}</p>
        <div>
          <Button type="button" onClick={onRotate}>
            {formatMessage('schedule.rotateFeedUrl')}
          </Button>
        </div>
      </>
    );
  } else {
    content = (
      <div className={dialog.copyRow}>
        <TextInput
          readOnly
          value={feedUrl}
          aria-label={formatMessage('schedule.feedUrlLabel')}
          onFocus={(event) => event.target.select()}
        />
        <Button type="button" onClick={onCopy} disabled={!feedUrl}>
          <Copy size={16} aria-hidden="true" />{' '}
          {formatMessage(isCopied ? 'schedule.feedUrlCopied' : 'schedule.copyFeedUrl')}
        </Button>
        <output className={dialog.visuallyHidden}>
          {isCopied && formatMessage('schedule.feedUrlCopied')}
        </output>
      </div>
    );
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        // The server revokes the old link at once, so closing now would lose the new one.
        if (!isRotatingToken) onClose();
      }}
      title={formatMessage('schedule.subscribeTitle')}
      description={formatMessage('schedule.subscribeDescription')}
      closeLabel={formatMessage('common.close')}
      width={560}
      footer={
        <Button type="button" variant="secondary" onClick={onClose} disabled={isRotatingToken}>
          {formatMessage('common.close')}
        </Button>
      }
    >
      <div className={dialog.form}>
        {content}
        <p className={dialog.hint}>{formatMessage('schedule.subscribeHint')}</p>
      </div>
    </Modal>
  );
};
