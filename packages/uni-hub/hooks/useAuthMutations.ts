import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useToast } from '@una';
import type { GoogleAuthResponse } from '@core/types/auth';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { authApi } from '@uni-hub/services/api.auth';

export interface MoodleCredentials {
  username: string;
  password: string;
}

export function googleLoginMutationOptions(
  queryClient: QueryClient,
): UseMutationOptions<{ data: GoogleAuthResponse }, Error, string> {
  return {
    mutationFn: (idToken) => authApi.loginWithGoogle(idToken),
    onSuccess: () => queryClient.clear(),
  };
}

export function logoutMutationOptions(
  queryClient: QueryClient,
): UseMutationOptions<void, Error, void> {
  return {
    mutationFn: () => authApi.logout(),
    onMutate: () => void queryClient.cancelQueries(),
    onSuccess: () => queryClient.clear(),
  };
}

export function useGoogleLogin(): UseMutationResult<{ data: GoogleAuthResponse }, Error, string> {
  return useMutation(googleLoginMutationOptions(useQueryClient()));
}

export function useLinkMoodle(): UseMutationResult<
  { data: GoogleAuthResponse },
  Error,
  MoodleCredentials
> {
  return useMutation({
    mutationFn: ({ username, password }) => authApi.linkMoodleAccount(username, password),
  });
}

export function useUnlinkMoodle(): UseMutationResult<{ data: GoogleAuthResponse }, Error, void> {
  return useMutation({ mutationFn: () => authApi.unlinkMoodleAccount() });
}

export function useLogout(): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { formatMessage } = useLanguage();

  return useMutation({
    ...logoutMutationOptions(queryClient),
    onError: () => {
      toast.error(formatMessage('auth.logoutError'));
    },
  });
}
