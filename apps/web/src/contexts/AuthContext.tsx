'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo } from 'react';
import type { ReactNode } from 'react';
import api, { setAuthTokens, clearAuthTokens, getStoredTokens, logout as logoutApi, getCurrentUserPlayer, cancelAccountDeletion as cancelDeletionApi } from '../services/api';
import { recordInviteProgress } from '../services/endpoints/invites';
import { clearPending, invitePath, type PendingEmail } from '../services/passwordless';
import type { User, Player } from '../types';

interface SignupResponse {
  browser_key?: string;
  phone_number?: string;
  email?: string;
  message?: string;
  [key: string]: unknown;
}

interface VerifyPasswordResetResponse {
  reset_token?: string;
  [key: string]: unknown;
}

interface AuthResponse {
  is_new_user?: boolean;
  access_token: string;
  refresh_token: string;
  profile_complete?: boolean;
}

interface AuthContextValue {
  user: User | null;
  currentUserPlayer: Player | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  sessionExpired: boolean;
  deletionScheduledAt: string | null | undefined;
  fetchCurrentUser: () => Promise<void>;
  loginWithGoogle: (credentialResponse: { credential?: string }, eligibilityToken?: string) => Promise<{ profile_complete: boolean }>;
  completeAppleLogin: (authorization: { id_token: string; code: string; state: string }, eligibilityToken?: string, signal?: AbortSignal) => Promise<{ profile_complete: boolean }>;
  finishEmail: (pending: PendingEmail, proof: string) => Promise<string>;
  loginWithPassword: (phoneNumber: string, password: string) => Promise<void>;
  loginWithSms: (phoneNumber: string, code: string) => Promise<void>;
  signup: (params: { phoneNumber?: string; password: string; firstName: string; lastName: string; email?: string; eligibilityToken: string }) => Promise<SignupResponse>;
  sendVerificationCode: (phoneNumber: string) => Promise<void>;
  verifyPhone: (phoneNumber: string, code: string) => Promise<{ profile_complete: boolean }>;
  resetPassword: (phoneNumber: string) => Promise<unknown>;
  verifyPasswordReset: (phoneNumber: string, code: string) => Promise<VerifyPasswordResetResponse>;
  confirmPasswordReset: (resetToken: string, newPassword: string) => Promise<unknown>;
  cancelAccountDeletion: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const normalizePhone = (phone: string | undefined | null) => phone?.trim();
const identifierFields = (identifier: string) => identifier.includes('@')
  ? { email: identifier.trim().toLowerCase() }
  : { phone_number: normalizePhone(identifier) };

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [currentUserPlayer, setCurrentUserPlayer] = useState<Player | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const fetchCurrentUser = useCallback(async () => {
    try {
      const response = await api.get('/api/auth/me');
      setUser(response.data);
      
      // Also fetch the current user's player profile
      try {
        const player = await getCurrentUserPlayer();
        setCurrentUserPlayer({
          ...player,
          first_name: player.nickname || player.first_name || (player.full_name?.split(' ')[0] ?? ''),
        });
      } catch (playerError: unknown) {
        // Player might not exist yet, that's okay
        const status = (playerError as { response?: { status?: number } }).response?.status;
        if (status !== 404) {
          console.error('Error fetching current user player:', playerError);
        }
        setCurrentUserPlayer(null);
      }
    } catch (error: unknown) {
      // Only clear tokens on 401 (unauthorized) - don't clear on network errors, 500s, etc.
      const isUnauthorized = (error as { response?: { status?: number } }).response?.status === 401;
      if (isUnauthorized) {
        clearAuthTokens();
        setUser(null);
        setCurrentUserPlayer(null);
        setSessionExpired(true);
      } else {
        // For other errors (network, 500, etc.), keep user logged in but log the error
        console.error('Error fetching current user (non-401):', error);
      }
    }
  }, []);

  useEffect(() => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (accessToken && refreshToken) {
      setAuthTokens(accessToken, refreshToken);
      fetchCurrentUser().finally(() => setIsInitializing(false));
    } else {
      clearAuthTokens();
      setIsInitializing(false);
    }
  }, [fetchCurrentUser]);

  // Track user via ref so the storage listener doesn't re-register on every user change
  const userRef = useRef<User | null>(user);
  useEffect(() => { userRef.current = user; }, [user]);

  // Cross-tab auth state sync: detect login/logout from other tabs via localStorage changes.
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== 'beach_access_token') return;

      if (!e.newValue) {
        // Another tab logged out — clear local state
        clearAuthTokens();
        setUser(null);
        setCurrentUserPlayer(null);
        setSessionExpired(true);
      } else if (!userRef.current && e.newValue) {
        // Another tab logged in — pick up the session
        const newRefresh = window.localStorage.getItem('beach_refresh_token');
        if (newRefresh) {
          setSessionExpired(false);
          setAuthTokens(e.newValue, newRefresh);
          fetchCurrentUser();
        }
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [fetchCurrentUser]);

  const handleAuthSuccess = useCallback(
    async (authResponse: AuthResponse, destination = window.location.pathname, emailVerified = false) => {
      setSessionExpired(false);
      setAuthTokens(authResponse.access_token, authResponse.refresh_token);
      if (invitePath(destination)) {
        void recordInviteProgress(destination.split('/')[2], emailVerified ? 'email_verified' : 'authenticated');
      }
      await fetchCurrentUser();
      // Return profile_complete flag for use in components
      return authResponse.profile_complete !== false;
    },
    [fetchCurrentUser]
  );

  const finishSignup = useCallback(async (data: AuthResponse, path: string) => {
    if (!data.is_new_user || !invitePath(path) || getStoredTokens().accessToken !== data.access_token) return path;
    try {
      const { data: result } = await api.post(`/api/invites/${path.split('/')[2]}/claim`);
      if (result.success) {
        await fetchCurrentUser();
        return '/home?tab=my-games';
      }
    } catch {
      // Leave the original invitation available for conflict handling or retry.
    }
    return path;
  }, [fetchCurrentUser]);

  const finishEmail = useCallback(async (pending: PendingEmail, proof: string) => {
    if (getStoredTokens().accessToken) throw new Error('Already signed in');
    const { data } = pending.signup
      ? await api.post('/api/auth/verify-email', {
          email: pending.email, code: proof,
          ...(proof.length === 43 ? { browser_key: pending.browser_key } : {}),
        })
      : await api.post('/api/auth/passwordless/verify', {
          email: pending.email, browser_key: pending.browser_key, proof,
        });
    if (getStoredTokens().accessToken) throw new Error('Account changed');
    await handleAuthSuccess(data, pending.destination, true);
    const destination = await finishSignup(data, pending.destination);
    if (destination !== pending.destination) {
      // A link often opens in a second tab. Keep the original invite in sync.
      try {
        localStorage.setItem('beach_claim_complete', pending.destination);
        localStorage.removeItem('beach_claim_complete');
      } catch { /* The confirming tab still navigates to My Games. */ }
    }
    clearPending(pending);
    return destination;
  }, [handleAuthSuccess, finishSignup]);

  const loginWithGoogle = useCallback(
    async (credentialResponse: { credential?: string }, eligibilityToken?: string) => {
      const response = await api.post('/api/auth/google', {
        id_token: credentialResponse.credential,
        eligibility_token: eligibilityToken,
      });
      const profileComplete = await handleAuthSuccess(response.data);
      const path = window.location.pathname;
      if (eligibilityToken && invitePath(path)) {
        const destination = await finishSignup(response.data, path);
        if (destination !== path) window.location.replace(destination);
      }
      return { profile_complete: profileComplete };
    },
    [handleAuthSuccess, finishSignup]
  );

  const loginWithPassword = useCallback(
    async (phoneNumber: string, password: string) => {
      const response = await api.post('/api/auth/login', {
        ...identifierFields(phoneNumber),
        password,
      });
      await handleAuthSuccess(response.data);
    },
    [handleAuthSuccess]
  );

  const loginWithSms = useCallback(
    async (phoneNumber: string, code: string) => {
      const response = await api.post('/api/auth/sms-login', {
        phone_number: normalizePhone(phoneNumber),
        code,
      });
      await handleAuthSuccess(response.data);
    },
    [handleAuthSuccess]
  );

  const completeAppleLogin = useCallback(async (authorization: { id_token: string; code: string; state: string }, eligibilityToken?: string, signal?: AbortSignal) => {
    const initiatingAccessToken = getStoredTokens().accessToken;
    const response = await api.post('/api/auth/apple/web/complete', {
      id_token: authorization.id_token, authorization_code: authorization.code,
      state: authorization.state, eligibility_token: eligibilityToken,
    }, { withCredentials: true, ...(signal ? { signal } : {}) });
    if (signal?.aborted || getStoredTokens().accessToken !== initiatingAccessToken) {
      throw new Error('Your account changed. Please start Apple sign-in again.');
    }
    const profile_complete = await handleAuthSuccess(response.data);
    const path = window.location.pathname;
    if (eligibilityToken && invitePath(path)) {
      const destination = await finishSignup(response.data, path);
      if (destination !== path) window.location.replace(destination);
    }
    return { profile_complete };
  }, [handleAuthSuccess, finishSignup]);

  const signup = useCallback(async ({ phoneNumber, password, firstName, lastName, email, eligibilityToken }: { phoneNumber?: string; password: string; firstName: string; lastName: string; email?: string; eligibilityToken: string }) => {
    const response = await api.post('/api/auth/signup', {
      ...(!phoneNumber && email ? { verification_link: 'web' } : {}),
      phone_number: normalizePhone(phoneNumber),
      password,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      email: email?.trim() || undefined,
      eligibility_token: eligibilityToken,
    });
    return response.data;
  }, []);

  const sendVerificationCode = useCallback(async (phoneNumber: string) => {
    await api.post(phoneNumber.includes('@') ? '/api/auth/send-email-verification' : '/api/auth/send-verification', identifierFields(phoneNumber));
  }, []);

  const verifyPhone = useCallback(
    async (phoneNumber: string, code: string) => {
      const response = await api.post(phoneNumber.includes('@') ? '/api/auth/verify-email' : '/api/auth/verify-phone', {
        ...identifierFields(phoneNumber),
        code,
      });
      const profileComplete = await handleAuthSuccess(response.data);
      return { profile_complete: profileComplete };
    },
    [handleAuthSuccess]
  );

  const resetPassword = useCallback(async (phoneNumber: string) => {
    const response = await api.post(phoneNumber.includes('@') ? '/api/auth/reset-password-email' : '/api/auth/reset-password', identifierFields(phoneNumber));
    return response.data;
  }, []);

  const verifyPasswordReset = useCallback(async (phoneNumber: string, code: string) => {
    const response = await api.post(phoneNumber.includes('@') ? '/api/auth/reset-password-email-verify' : '/api/auth/reset-password-verify', {
      ...identifierFields(phoneNumber),
      code,
    });
    return response.data;
  }, []);

  const confirmPasswordReset = useCallback(async (resetToken: string, newPassword: string) => {
    const response = await api.post('/api/auth/reset-password-confirm', {
      reset_token: resetToken,
      new_password: newPassword,
    });
    // Password reset returns auth tokens, so log the user in automatically
    await handleAuthSuccess(response.data);
    return response.data;
  }, [handleAuthSuccess]);

  const cancelAccountDeletion = useCallback(async () => {
    await cancelDeletionApi();
    await fetchCurrentUser();
  }, [fetchCurrentUser]);

  const logout = useCallback(async () => {
    try {
      // Try to call the backend logout endpoint to invalidate refresh tokens
      await logoutApi();
    } catch (error) {
      // Even if the backend call fails, we still want to clear local tokens
      // The user is already logged out from the client side
      console.error('Error calling logout endpoint:', error);
    } finally {
      // Always clear local tokens and user state
      clearAuthTokens();
      setUser(null);
      setCurrentUserPlayer(null);
    }
  }, []);

  const value = useMemo(() => ({
    user,
    currentUserPlayer,
    isAuthenticated: Boolean(user),
    isInitializing,
    sessionExpired,
    deletionScheduledAt: user?.deletion_scheduled_at || null,
    fetchCurrentUser,
    finishEmail,
    loginWithGoogle,
    completeAppleLogin,
    loginWithPassword,
    loginWithSms,
    signup,
    sendVerificationCode,
    verifyPhone,
    resetPassword,
    verifyPasswordReset,
    confirmPasswordReset,
    cancelAccountDeletion,
    logout,
  }), [
    user,
    currentUserPlayer,
    isInitializing,
    sessionExpired,
    fetchCurrentUser,
    finishEmail,
    loginWithGoogle,
    completeAppleLogin,
    loginWithPassword,
    loginWithSms,
    signup,
    sendVerificationCode,
    verifyPhone,
    resetPassword,
    verifyPasswordReset,
    confirmPasswordReset,
    cancelAccountDeletion,
    logout,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
