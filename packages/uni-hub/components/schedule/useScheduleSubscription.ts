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
  const [feedUrl, setFeedUrl] = useState('');
  const [hasExistingToken, setHasExistingToken] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRequestIdRef = useRef(0);
  const isOpenRef = useRef(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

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

  const clearCopied = useCallback((): void => {
    clearTimeout(copiedTimerRef.current);
    setIsCopied(false);
  }, []);

  useEffect(
    () => () => {
      activeRequestIdRef.current += 1;
      isOpenRef.current = false;
      clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const failWith = useCallback(
    (key: TranslationKey): void => {
      const message = formatMessage(key);

      setError(message);
      toast.error(message);
    },
    [formatMessage, toast],
  );

  const startRequest = useCallback((): number => {
    const requestId = activeRequestIdRef.current + 1;

    activeRequestIdRef.current = requestId;
    clearCopied();
    setError(null);

    return requestId;
  }, [clearCopied]);

  const isCurrent = useCallback(
    (requestId: number): boolean => isOpenRef.current && activeRequestIdRef.current === requestId,
    [],
  );

  const openSubscribe = useCallback((): void => {
    const requestId = startRequest();

    isOpenRef.current = true;
    setIsOpen(true);
    setFeedUrl('');
    setHasExistingToken(false);

    createSubscriptionToken()
      .then((response) => {
        if (!isCurrent(requestId)) {
          return;
        }

        const token = response.data?.token;

        if (token) {
          setFeedUrl(timetableApi.getIcsFeedUrl(token));
        } else if (token === null) {
          setHasExistingToken(true);
        } else {
          failWith('schedule.subscribeError');
        }
      })
      .catch(() => {
        if (isCurrent(requestId)) {
          failWith('schedule.subscribeError');
        }
      });
  }, [createSubscriptionToken, failWith, isCurrent, startRequest]);

  const rotateFeedUrl = useCallback((): void => {
    const requestId = startRequest();

    rotateSubscriptionToken()
      .then((response) => {
        if (!isCurrent(requestId)) {
          return;
        }

        if (response.data?.token) {
          setFeedUrl(timetableApi.getIcsFeedUrl(response.data.token));
          setHasExistingToken(false);
        } else {
          failWith('schedule.rotateFeedError');
        }
      })
      .catch(() => {
        if (isCurrent(requestId)) {
          failWith('schedule.rotateFeedError');
        }
      });
  }, [failWith, isCurrent, rotateSubscriptionToken, startRequest]);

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
    activeRequestIdRef.current += 1;
    isOpenRef.current = false;
    setIsOpen(false);
    setError(null);
    setFeedUrl('');
    setHasExistingToken(false);
    clearCopied();
    resetTokenMutation();
    resetRotateMutation();
  }, [clearCopied, resetRotateMutation, resetTokenMutation]);

  return {
    isOpen,
    feedUrl,
    hasExistingToken,
    isCopied,
    isLoadingToken,
    isRotatingToken,
    error,
    openSubscribe,
    rotateFeedUrl,
    copyFeedUrl,
    closeSubscribe,
  };
}
