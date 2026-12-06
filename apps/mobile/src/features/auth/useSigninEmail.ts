import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useRequestSigninEmail() {
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      api.requestSigninEmail(email, password),
    gcTime: 0,
    retry: false,
  });
}

export function useVerifySigninEmail() {
  return useMutation({
    mutationFn: ({ email, code }: { email: string; code: string }) =>
      api.verifySigninEmail(email, code),
    gcTime: 0,
    retry: false,
  });
}
