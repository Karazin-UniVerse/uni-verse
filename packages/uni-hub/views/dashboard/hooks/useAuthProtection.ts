import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { isLoggedIn } from '@core/utils/auth';
import { clearUserSessionStorage, readSessionUser } from '@uni-hub/services/api.session';
import { useGamificationStore } from '@uni-hub/store/useGamificationStore';
import { STORAGE_KEYS } from '@core/constants/storage';

export function useAuthProtection(userId: string | null): void {
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    const verifySession = (): boolean => {
      const sessionUser = readSessionUser();

      if (isLoggedIn() && !sessionUser) {
        clearUserSessionStorage();
        queryClient.clear();
        router.replace('/login');

        return false;
      }

      if (!isLoggedIn() || !sessionUser || !userId || sessionUser.id !== userId) {
        useGamificationStore.getState().setActiveUser(null);
        queryClient.clear();
        router.replace('/login');

        return false;
      }

      return true;
    };

    verifySession();

    const onStorage = (event: StorageEvent): void => {
      if (
        !event.key ||
        event.key === STORAGE_KEYS.SESSION_USER ||
        event.key === STORAGE_KEYS.IS_LOGGED_IN
      ) {
        verifySession();
      }
    };

    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, [userId, router, queryClient]);
}
