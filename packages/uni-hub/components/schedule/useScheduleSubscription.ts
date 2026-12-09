import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useToast } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { timetableApi } from '@uni-hub/services/api.timetable';

export type UseScheduleSubscriptionResult = {
  isOpen: boolean;
  feedUrl: string;
  hasExistingToken: boolean;
  isCopied: boolean;
  isLoadingToken: boolean;
  isRotatingToken: boolean;
  error: string | null;
  openSubscribe: () => void;
  retrySubscribe: () => void;
  rotateFeedUrl: () => void;
  copyFeedUrl: () => Promise<void>;
  closeSubscribe: () => void;
};

export function useScheduleSubscription(): UseScheduleSubscriptionResult {
  const { formatMessage } = useLanguage();
  const toast = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [feedUrl, setFeedUrl] = useState('');
  const [hasExistingToken, setHasExistingToken] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRequestIdRef = useRef(0);
  const isOpenRef = useRef(false);

  const {
    mutateAsync: createSubscriptionToken,
    reset: resetTokenMutation,
    isPending: isLoadingToken,
  } = useMutation({
    mutationFn: () => timetableApi.createSubscriptionToken(),
  });
  const {
    mutateAsync: rotateSubscriptionToken,
    reset: resetRotateMutation,
    isPending: isRotatingToken,
  } = useMutation({
    mutationFn: () => timetableApi.rotateSubscriptionToken(),
  });

  useEffect(
    () => () => {
      activeRequestIdRef.current += 1;
      isOpenRef.current = false;
    },
    [],
  );

  const requestSubscriptionToken = useCallback(async (): Promise<void> => {
    const requestId = activeRequestIdRef.current + 1;

    activeRequestIdRef.current = requestId;
    isOpenRef.current = true;
    setIsOpen(true);
    setIsCopied(false);
    setError(null);
    setFeedUrl('');
    setHasExistingToken(false);

    try {
      const response = await createSubscriptionToken();

      if (!isOpenRef.current || activeRequestIdRef.current !== requestId) {
        return;
      }

      if (response.data?.token) {
        setFeedUrl(timetableApi.getIcsFeedUrl(response.data.token));
        setHasExistingToken(false);
      } else if (response.data && response.data.token === null) {
        setHasExistingToken(true);
      } else {
        const errorMsg = formatMessage('schedule.subscribeError');

        setError(errorMsg);
        toast.error(errorMsg);
      }
    } catch {
      if (!isOpenRef.current || activeRequestIdRef.current !== requestId) {
        return;
      }

      const errorMsg = formatMessage('schedule.subscribeError');

      setError(errorMsg);
      toast.error(errorMsg);
    }
  }, [createSubscriptionToken, formatMessage, toast]);

  const requestRotateToken = useCallback(async (): Promise<void> => {
    const requestId = activeRequestIdRef.current + 1;

    activeRequestIdRef.current = requestId;
    setIsCopied(false);
    setError(null);

    try {
      const response = await rotateSubscriptionToken();

      if (!isOpenRef.current || activeRequestIdRef.current !== requestId) {
        return;
      }

      if (response.data?.token) {
        setFeedUrl(timetableApi.getIcsFeedUrl(response.data.token));
        setHasExistingToken(false);
      } else {
        const errorMsg = formatMessage('schedule.rotateFeedError');

        setError(errorMsg);
        toast.error(errorMsg);
      }
    } catch {
      if (!isOpenRef.current || activeRequestIdRef.current !== requestId) {
        return;
      }

      const errorMsg = formatMessage('schedule.rotateFeedError');

      setError(errorMsg);
      toast.error(errorMsg);
    }
  }, [formatMessage, rotateSubscriptionToken, toast]);

  const openSubscribe = useCallback((): void => {
    void requestSubscriptionToken();
  }, [requestSubscriptionToken]);

  const retrySubscribe = useCallback((): void => {
    void requestSubscriptionToken();
  }, [requestSubscriptionToken]);

  const rotateFeedUrl = useCallback((): void => {
    void requestRotateToken();
  }, [requestRotateToken]);

  const copyFeedUrl = useCallback(async (): Promise<void> => {
    if (!feedUrl) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error(formatMessage('schedule.copyLinkError'));

      return;
    }

    try {
      await navigator.clipboard.writeText(feedUrl);
      setIsCopied(true);
    } catch {
      toast.error(formatMessage('schedule.copyLinkError'));
    }
  }, [feedUrl, formatMessage, toast]);

  const closeSubscribe = useCallback((): void => {
    activeRequestIdRef.current += 1;
    isOpenRef.current = false;
    setIsOpen(false);
    setError(null);
    setFeedUrl('');
    setHasExistingToken(false);
    setIsCopied(false);
    resetTokenMutation();
    resetRotateMutation();
  }, [resetRotateMutation, resetTokenMutation]);

  return {
    isOpen,
    feedUrl,
    hasExistingToken,
    isCopied,
    isLoadingToken,
    isRotatingToken,
    error,
    openSubscribe,
    retrySubscribe,
    rotateFeedUrl,
    copyFeedUrl,
    closeSubscribe,
  };
}
