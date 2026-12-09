import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isSafeMeetingUrl } from '@core/utils/timetable/ics';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { invalidateMySchedule } from '@uni-hub/queries/timetable/cache';
import { timetableApi } from '@uni-hub/services/api.timetable';

import type { ScheduleEvent } from './ScheduleView.types';

type UpdateMeetingUrlVariables = {
  assignmentId: string;
  meetingUrl?: string;
};

export type UseMeetingUrlEditorResult = {
  editingEvent: ScheduleEvent | null;
  meetingUrlInput: string;
  meetingUrlError: string | null;
  isSavingUrl: boolean;
  setMeetingUrlInput: (value: string) => void;
  openEditor: (event: ScheduleEvent) => void;
  closeEditor: () => void;
  saveMeetingUrl: () => Promise<void>;
};

export function useMeetingUrlEditor(): UseMeetingUrlEditorResult {
  const { formatMessage } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editingEvent, setEditingEvent] = useState<ScheduleEvent | null>(null);
  const [meetingUrlInput, setMeetingUrlInput] = useState('');
  const [meetingUrlError, setMeetingUrlError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const updateUrlMutation = useMutation({
    mutationFn: ({ assignmentId, meetingUrl }: UpdateMeetingUrlVariables) =>
      timetableApi.updateMeetingUrl(assignmentId, meetingUrl),
    onSuccess: () => invalidateMySchedule(queryClient),
  });

  const openEditor = useCallback((event: ScheduleEvent): void => {
    setEditingEvent(event);
    setMeetingUrlInput(event.meetingUrl ?? '');
    setMeetingUrlError(null);
  }, []);

  const closeEditor = useCallback((): void => {
    setEditingEvent(null);
    setMeetingUrlError(null);
  }, []);

  const saveMeetingUrl = useCallback(async (): Promise<void> => {
    if (isSubmittingRef.current || !editingEvent?.teachingAssignmentId) {
      return;
    }

    const trimmedUrl = meetingUrlInput.trim();

    if (trimmedUrl !== '' && !isSafeMeetingUrl(trimmedUrl)) {
      const errorMsg = formatMessage('schedule.invalidMeetingUrl');

      setMeetingUrlError(errorMsg);
      toast.error(errorMsg);

      return;
    }

    isSubmittingRef.current = true;
    setMeetingUrlError(null);
    const nextUrl = trimmedUrl === '' ? undefined : trimmedUrl;

    try {
      await updateUrlMutation.mutateAsync({
        assignmentId: editingEvent.teachingAssignmentId,
        meetingUrl: nextUrl,
      });
      toast.success(formatMessage('schedule.meetingUrlSaved'));
      setEditingEvent(null);
    } catch {
      const errorMsg = formatMessage('schedule.updateMeetingUrlError');

      setMeetingUrlError(errorMsg);
      toast.error(errorMsg);
    } finally {
      isSubmittingRef.current = false;
    }
  }, [editingEvent, formatMessage, meetingUrlInput, toast, updateUrlMutation]);

  return {
    editingEvent,
    meetingUrlInput,
    meetingUrlError,
    isSavingUrl: updateUrlMutation.isPending,
    setMeetingUrlInput,
    openEditor,
    closeEditor,
    saveMeetingUrl,
  };
}
