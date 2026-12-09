import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RESPONSE_CODES } from '@core/constants/response-codes';
import { RESCHEDULE_SCOPE } from '@core/constants/timetable';
import type { ReschedulePreviewResponse, RescheduleProposalInput } from '@core/types/timetable';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import {
  invalidateMySchedule,
  invalidateRescheduleRequests,
} from '@uni-hub/queries/timetable/cache';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { hasHttpStatus } from '@uni-hub/utils/httpErrors';
import { formatKyivIsoDate, getPairNumber } from './helpers';

import type { RescheduleFormValues, ScheduleEvent } from './ScheduleView.types';

const INVALID_PROPOSAL_PATTERN =
  /Invalid rescheduling proposal|STARTED_EVENT|OUTSIDE_CALENDAR|INVALID_TARGET|NO_CHANGE/;

function getRescheduleErrorKey(
  failure: unknown,
): 'schedule.rescheduleConflict' | 'schedule.rescheduleInvalid' | 'schedule.rescheduleError' {
  const message = failure instanceof Error ? failure.message : '';

  if (hasHttpStatus(failure, RESPONSE_CODES.CONFLICT)) {
    return 'schedule.rescheduleConflict';
  }

  if (INVALID_PROPOSAL_PATTERN.test(message)) {
    return 'schedule.rescheduleInvalid';
  }

  return 'schedule.rescheduleError';
}

function buildRescheduleSignature(eventId: string, values: RescheduleFormValues): string {
  return JSON.stringify({
    eventId,
    newDate: values.newDate,
    newPair: Number(values.newPair),
    reason: values.reason.trim(),
    scope: values.scope,
  });
}

const DEFAULT_FORM_VALUES: RescheduleFormValues = {
  newDate: '',
  newPair: '1',
  reason: '',
  scope: RESCHEDULE_SCOPE.ONCE,
};

type UseEventRescheduleOptions = {
  isAdmin: boolean;
  canReschedule: boolean;
  onNavigateDate: (date: Date) => void;
};

export type UseEventRescheduleResult = {
  reschedulingEvent: ScheduleEvent | null;
  values: RescheduleFormValues;
  preview: ReschedulePreviewResponse | null;
  isPreviewCurrent: boolean;
  isSaving: boolean;
  error: string | null;
  startReschedule: (event: ScheduleEvent) => void;
  updateFields: (patch: Partial<RescheduleFormValues>) => void;
  submitReschedule: () => Promise<void>;
  closeReschedule: () => void;
};

export function useEventReschedule({
  isAdmin,
  canReschedule,
  onNavigateDate,
}: UseEventRescheduleOptions): UseEventRescheduleResult {
  const { formatMessage } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reschedulingEvent, setReschedulingEvent] = useState<ScheduleEvent | null>(null);
  const [values, setValues] = useState<RescheduleFormValues>(DEFAULT_FORM_VALUES);
  const [preview, setPreview] = useState<ReschedulePreviewResponse | null>(null);
  const [previewSignature, setPreviewSignature] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const previewMutation = useMutation({
    mutationFn: (proposal: RescheduleProposalInput) => timetableApi.previewReschedule(proposal),
  });

  const confirmMutation = useMutation({
    mutationFn: async (proposal: RescheduleProposalInput): Promise<ReschedulePreviewResponse> => {
      if (isAdmin) {
        const response = await timetableApi.rescheduleEvent(proposal.eventId, {
          newDate: proposal.newDate,
          newPair: proposal.newPair,
          scope: proposal.scope,
          reason: proposal.reason,
        });

        return response.data;
      }

      await timetableApi.createRescheduleRequest(proposal);

      return { changes: [] };
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateMySchedule(queryClient),
        invalidateRescheduleRequests(queryClient),
      ]);
    },
  });

  const currentSignature = reschedulingEvent
    ? buildRescheduleSignature(reschedulingEvent.id, values)
    : '';
  const isPreviewCurrent = Boolean(preview) && previewSignature === currentSignature;

  const startReschedule = useCallback((event: ScheduleEvent): void => {
    setReschedulingEvent(event);
    setValues({
      newDate: formatKyivIsoDate(event.start),
      newPair: String(getPairNumber(event.start)),
      reason: '',
      scope: RESCHEDULE_SCOPE.ONCE,
    });
    setPreview(null);
    setPreviewSignature('');
    setError(null);
  }, []);

  const updateFields = useCallback((patch: Partial<RescheduleFormValues>): void => {
    setValues((previous) => ({ ...previous, ...patch }));
    setPreview(null);
    setPreviewSignature('');
  }, []);

  const closeReschedule = useCallback((): void => {
    setReschedulingEvent(null);
    setPreview(null);
    setPreviewSignature('');
    setError(null);
  }, []);

  const submitReschedule = useCallback(async (): Promise<void> => {
    if (
      isSubmittingRef.current ||
      !reschedulingEvent ||
      !canReschedule ||
      !values.newDate ||
      !values.reason.trim()
    ) {
      return;
    }

    isSubmittingRef.current = true;
    setError(null);

    const proposal: RescheduleProposalInput = {
      eventId: reschedulingEvent.id,
      newDate: values.newDate,
      newPair: Number(values.newPair),
      reason: values.reason.trim(),
      scope: values.scope,
    };
    const signature = buildRescheduleSignature(reschedulingEvent.id, values);

    try {
      if (previewSignature !== signature) {
        const response = await previewMutation.mutateAsync(proposal);

        setPreview(response.data);
        setPreviewSignature(signature);

        return;
      }

      if (!isAdmin) {
        await confirmMutation.mutateAsync(proposal);
        toast.success(formatMessage('schedule.requestSubmitted'));
        setReschedulingEvent(null);

        return;
      }

      const data = await confirmMutation.mutateAsync(proposal);
      const moved = data.changes.find((change) => change.eventId === reschedulingEvent.id);

      if (moved) {
        const [year, month, day] = moved.newDate.split('-').map(Number);

        onNavigateDate(new Date(year, month - 1, day));
      }

      toast.success(formatMessage('schedule.rescheduleSuccess'));
      setReschedulingEvent(null);
    } catch (failure) {
      setError(formatMessage(getRescheduleErrorKey(failure)));
    } finally {
      isSubmittingRef.current = false;
    }
  }, [
    canReschedule,
    confirmMutation,
    formatMessage,
    isAdmin,
    onNavigateDate,
    previewMutation,
    previewSignature,
    reschedulingEvent,
    toast,
    values,
  ]);

  return {
    reschedulingEvent,
    values,
    preview,
    isPreviewCurrent,
    isSaving: previewMutation.isPending || confirmMutation.isPending,
    error,
    startReschedule,
    updateFields,
    submitReschedule,
    closeReschedule,
  };
}
