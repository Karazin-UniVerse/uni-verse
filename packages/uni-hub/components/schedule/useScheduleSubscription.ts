import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import { timetableApi } from '@uni-hub/services/api.timetable';

const COPIED_FEEDBACK_MS = 2000;

export type UseScheduleSubscriptionResult = {
  isOpen: boolean;
  feedUrl: string;
  hasExistingToken: boolean;
  isCopied: boolean;
  isLoadingToken: boolean;
  isRotatingToken: boolean;
  error: string | null;
  openSubscribe: () => void;
  rotateFeedUrl: () => void;
  copyFeedUrl: () => Promise<void>;
  closeSubscribe: () => void;
};

export function useScheduleSubscription(): UseScheduleSubscriptionResult {
  const { formatMessage } = useLanguage();
  const toast = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // gcTime 0: the response holds the plain token, so it must not outlive the dialog.
  const createMutation = useMutation({
    mutationFn: () => timetableApi.createSubscriptionToken(),
    gcTime: 0,
  });
  const rotateMutation = useMutation({
    mutationFn: () => timetableApi.rotateSubscriptionToken(),
    gcTime: 0,
  });
  const { mutate: createToken, reset: resetCreate } = createMutation;
  const { mutate: rotateToken, reset: resetRotate } = rotateMutation;

  const createdToken = createMutation.data?.data?.token;
  const rotatedToken = rotateMutation.data?.data?.token;
  const token = rotatedToken || createdToken;
  const feedUrl = token ? timetableApi.getIcsFeedUrl(token) : '';
  // A null token means a subscription already exists; an empty response is a failure.
  const isCreateFailed =
    createMutation.isError || (createMutation.isSuccess && !createdToken && createdToken !== null);
  const isRotateFailed = rotateMutation.isError || (rotateMutation.isSuccess && !rotatedToken);

  let errorKey: TranslationKey | null = null;

  if (isRotateFailed) {
    errorKey = 'schedule.rotateFeedError';
  } else if (isCreateFailed) {
    errorKey = 'schedule.subscribeError';
  }

  const clearCopied = useCallback((): void => {
    clearTimeout(copiedTimerRef.current);
    setIsCopied(false);
  }, []);

  useEffect(() => () => clearTimeout(copiedTimerRef.current), []);

  const resetRequests = useCallback((): void => {
    clearCopied();
    resetCreate();
    resetRotate();
  }, [clearCopied, resetCreate, resetRotate]);

  const openSubscribe = useCallback((): void => {
    const notifyFailure = (): void => {
      toast.error(formatMessage('schedule.subscribeError'));
    };

    resetRequests();
    setIsOpen(true);
    createToken(undefined, {
      onSuccess: ({ data }) => {
        if (!data?.token && data?.token !== null) {
          notifyFailure();
        }
      },
      onError: notifyFailure,
    });
  }, [createToken, formatMessage, resetRequests, toast]);

  const rotateFeedUrl = useCallback((): void => {
    const notifyFailure = (): void => {
      toast.error(formatMessage('schedule.rotateFeedError'));
    };

    clearCopied();
    rotateToken(undefined, {
      onSuccess: ({ data }) => {
        if (!data?.token) {
          notifyFailure();
        }
      },
      onError: notifyFailure,
    });
  }, [clearCopied, formatMessage, rotateToken, toast]);

  const copyFeedUrl = useCallback(async (): Promise<void> => {
    if (!feedUrl) {
      return;
    }

    if (!navigator.clipboard?.writeText) {
      toast.error(formatMessage('schedule.copyLinkError'));

      return;
    }

    try {
      await navigator.clipboard.writeText(feedUrl);
      clearTimeout(copiedTimerRef.current);
      setIsCopied(true);
      copiedTimerRef.current = setTimeout(() => setIsCopied(false), COPIED_FEEDBACK_MS);
    } catch {
      toast.error(formatMessage('schedule.copyLinkError'));
    }
  }, [feedUrl, formatMessage, toast]);

  const closeSubscribe = useCallback((): void => {
    setIsOpen(false);
    resetRequests();
  }, [resetRequests]);

  return {
    isOpen,
    feedUrl,
    hasExistingToken: createdToken === null && !rotatedToken,
    isCopied,
    isLoadingToken: createMutation.isPending,
    isRotatingToken: rotateMutation.isPending,
    error: errorKey && formatMessage(errorKey),
    openSubscribe,
    rotateFeedUrl,
    copyFeedUrl,
    closeSubscribe,
  };
}
