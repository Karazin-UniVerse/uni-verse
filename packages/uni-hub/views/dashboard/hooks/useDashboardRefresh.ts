'use client';

import { useCallback, useState } from 'react';
import { useToast } from '@una';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';

export interface UseDashboardRefreshParams {
  enabled: boolean;
  refetchDashboard: () => Promise<{ isError: boolean }>;
  refetchPlatform: () => Promise<{ isError: boolean }>;
  refetchProfile: () => Promise<{ isError: boolean }>;
}

export interface UseDashboardRefreshResult {
  isRefreshing: boolean;
  manualSyncTime: number | null;
  refresh: () => Promise<void>;
}

export function useDashboardRefresh({
  enabled,
  refetchDashboard,
  refetchPlatform,
  refetchProfile,
}: UseDashboardRefreshParams): UseDashboardRefreshResult {
  const toast = useToast();
  const { formatMessage } = useLanguage();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [manualSyncTime, setManualSyncTime] = useState<number | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setIsRefreshing(true);

    try {
      if (!enabled) {
        const platformResult = await refetchPlatform();

        if (!platformResult?.isError) {
          const nowTimestamp = Date.now();

          setManualSyncTime(nowTimestamp);

          safeLocalStorage.setItem(STORAGE_KEYS.LAST_SYNC_TIME, String(nowTimestamp));

          toast.success(formatMessage('dashboard.syncSuccess'));
        } else {
          toast.error(formatMessage('dashboard.loadError'));
        }

        return;
      }

      const [result, platformResult, profileResult] = await Promise.all([
        refetchDashboard(),
        refetchPlatform(),
        refetchProfile(),
      ]);

      if (!result?.isError && !platformResult?.isError && !profileResult.isError) {
        const nowTimestamp = Date.now();

        setManualSyncTime(nowTimestamp);
        toast.success(formatMessage('dashboard.syncSuccess'));
      } else {
        toast.error(formatMessage('dashboard.loadError'));
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [enabled, refetchDashboard, refetchPlatform, refetchProfile, toast, formatMessage]);

  return {
    isRefreshing,
    manualSyncTime,
    refresh,
  };
}
