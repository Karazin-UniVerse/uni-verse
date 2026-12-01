import React from 'react';
import { ScheduleMeetingDialog } from './ScheduleMeetingDialog';
import { ScheduleRescheduleDialog } from './ScheduleRescheduleDialog';
import { ScheduleSubscribeDialog } from './ScheduleSubscribeDialog';

import type { ScheduleEvent } from './ScheduleView.types';
import type { UseEventRescheduleResult } from './useEventReschedule';
import type { UseMeetingUrlEditorResult } from './useMeetingUrlEditor';
import type { UseScheduleSubscriptionResult } from './useScheduleSubscription';

type ScheduleDialogsProps = {
  locale: string;
  subscription: UseScheduleSubscriptionResult;
  meetingEditor: UseMeetingUrlEditorResult;
  reschedule: UseEventRescheduleResult;
  onStartReschedule?: (event: ScheduleEvent) => void;
};

export const ScheduleDialogs: React.FC<ScheduleDialogsProps> = ({
  locale,
  subscription,
  meetingEditor,
  reschedule,
  onStartReschedule,
}) => (
  <>
    <ScheduleSubscribeDialog
      open={subscription.isOpen}
      feedUrl={subscription.feedUrl}
      hasExistingToken={subscription.hasExistingToken}
      isCopied={subscription.isCopied}
      isLoadingToken={subscription.isLoadingToken}
      isRotatingToken={subscription.isRotatingToken}
      error={subscription.error}
      onCopy={() => void subscription.copyFeedUrl()}
      onRetry={subscription.retrySubscribe}
      onRotate={subscription.rotateFeedUrl}
      onClose={subscription.closeSubscribe}
    />
    <ScheduleMeetingDialog
      event={meetingEditor.editingEvent}
      url={meetingEditor.meetingUrlInput}
      error={meetingEditor.meetingUrlError}
      isSaving={meetingEditor.isSavingUrl}
      locale={locale}
      onUrlChange={meetingEditor.setMeetingUrlInput}
      onSave={() => void meetingEditor.saveMeetingUrl()}
      onClose={meetingEditor.closeEditor}
      onReschedule={onStartReschedule}
    />
    <ScheduleRescheduleDialog
      event={reschedule.reschedulingEvent}
      values={reschedule.values}
      preview={reschedule.preview}
      isPreviewCurrent={reschedule.isPreviewCurrent}
      isSaving={reschedule.isSaving}
      error={reschedule.error}
      locale={locale}
      onChange={reschedule.updateFields}
      onSubmit={() => void reschedule.submitReschedule()}
      onClose={reschedule.closeReschedule}
    />
  </>
);
