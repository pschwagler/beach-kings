/**
 * Authentication context for the Beach League mobile app.
 * Provides auth state, login/signup/OAuth actions, and route guarding.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter, useRootNavigationState, useSegments } from 'expo-router';
import { api } from '@/lib/api';
import { routes } from '@/lib/navigation';
import { recordInviteProgress } from '@/features/player-invites/queries';
import { usePendingEmail } from '@/features/auth/usePendingEmail';
import SessionRestoreNotice from '@/features/auth/SessionRestoreNotice';
// Import the leaf query module directly. The player feature barrel exports
// mutations that consume AuthContext, so importing the barrel here creates a
// runtime cycle during app bootstrap.
import { playerQueries } from '@/features/player/queries';
import { useDevelopmentAuthExtension } from '@/components/dev/authExtension';
import type { DevelopmentAuthExtension } from '@/components/dev/authExtension.types';
import { retirePushInstallation } from '@/features/notifications/pushInstallationStore';
import {
  activatePersistedAuth,
  isAuthRetired,
  markAuthRetired,
} from '@/features/auth/authRetirementStore';
import { completesWithin, settleWithin } from '@/features/auth/deadline';
import { setTelemetryUser } from '@/telemetry/sentry';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface User {
  readonly id: number;
  readonly phone_number: string | null;
  readonly email: string | null;
  readonly is_verified: boolean;
  readonly auth_provider: string;
  /** True when the user has a password set (false for OAuth-only accounts). */
  readonly has_password: boolean;
  readonly needs_signin_email?: boolean;
  /** Whether the user has a Google account linked. */
  readonly google_connected: boolean;
  /** Whether the user has an Apple account linked. */
  readonly apple_connected: boolean;
  /** Whether the user's profile is hidden from public discovery. */
  readonly profile_is_private: boolean;
  /** Whether the user's game history is visible to others. */
  readonly show_game_history: boolean;
  /** ISO timestamp when account deletion was scheduled, or null. */
  readonly deletion_scheduled_at: string | null;
  readonly moderation_status: 'active' | 'suspended' | 'banned';
  readonly moderation_expires_at: string | null;
  readonly moderation_case_id: number | null;
  readonly interaction_restricted_until: string | null;
  readonly interaction_restriction_case_id: number | null;
}

interface AuthState {
  readonly user: User | null;
  readonly isLoading: boolean;
  readonly isAuthenticated: boolean;
  readonly profileComplete: boolean;
  readonly isNewUser: boolean;
}

interface LoginWithEmailParams {
  readonly email: string;
  readonly password: string;
}

interface LoginWithPhoneParams {
  readonly phoneNumber: string;
  readonly password: string;
}

interface SignupParams {
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly phoneNumber?: string;
  readonly eligibilityToken: string;
}

interface CoreAuthContextValue extends AuthState {
  readonly startInviteAuth: (token: string, mode: 'signup' | 'login') => void;
  readonly login: (
    params: LoginWithEmailParams | LoginWithPhoneParams,
  ) => Promise<void>;
  readonly signup: (params: SignupParams) => Promise<void>;
  readonly sendLoginCode: (phoneNumber: string) => Promise<void>;
  readonly loginWithSms: (phoneNumber: string, code: string) => Promise<void>;
  readonly loginWithGoogle: (idToken: string, eligibilityToken?: string) => Promise<void>;
  readonly loginWithApple: (credential: {
    readonly idToken: string;
    readonly authorizationCode: string;
    readonly eligibilityToken?: string;
  }) => Promise<void>;
  readonly verifyPhone: (phoneNumber: string, code: string) => Promise<void>;
  readonly resendSignupEmail: (email: string) => Promise<void>;
  readonly pendingLoginEmail: string | null;
  readonly requestEmailLogin: (email: string) => Promise<void>;
  readonly verifyEmailLogin: (proof: string) => Promise<void>;
  readonly pendingSignupEmail: string | null;
  readonly verifyEmail: (email: string, code: string) => Promise<void>;
  readonly logout: () => Promise<void>;
  readonly rotateSessionTokens: (
    accessToken: string,
    refreshToken: string,
  ) => Promise<boolean>;
  readonly setProfileComplete: (complete: boolean) => void;
  readonly refreshUser: () => Promise<void>;
}

type AuthContextValue = CoreAuthContextValue &
  Partial<DevelopmentAuthExtension>;

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Hook to access auth state and actions.
 * Must be used within AuthProvider.
 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

interface AuthProviderProps {
  readonly children: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface AuthResponse {
  readonly access_token: string;
  readonly refresh_token: string;
  readonly user_id: number;
  readonly phone_number?: string | null;
  readonly email?: string | null;
  readonly is_verified: boolean;
  readonly auth_provider?: string;
  readonly profile_complete?: boolean | null;
  readonly is_new_user?: boolean;
  /** True when the user has a password set; absent or false for OAuth-only accounts. */
  readonly has_password?: boolean;
}

/** Convert an auth response into the canonical client-side identity. */
function parseAuthResponse(response: AuthResponse): {
  readonly user: User;
  readonly isNewUser: boolean;
} {
  const user: User = {
    id: response.user_id,
    phone_number: response.phone_number ?? null,
    email: response.email ?? null,
    is_verified: response.is_verified,
    auth_provider: response.auth_provider ?? 'phone',
    has_password: response.has_password !== false,
    google_connected: false,
    apple_connected: false,
    profile_is_private: false,
    show_game_history: false,
    deletion_scheduled_at: null,
    moderation_status: 'active',
    moderation_expires_at: null,
    moderation_case_id: null,
    interaction_restricted_until: null,
    interaction_restriction_case_id: null,
  };

  return {
    user,
    isNewUser: response.is_new_user ?? false,
  };
}

/** A profile is "complete" only when all required fields are present. */
function isProfileComplete(
  player:
    | {
        readonly gender?: string | null;
        readonly level?: string | number | null;
        readonly city?: string | null;
        readonly state?: string | null;
        readonly location_id?: string | null;
      }
    | null
    | undefined,
): boolean {
  if (!player) return false;
  return Boolean(
    player.gender &&
    player.level &&
    player.city &&
    player.state &&
    player.location_id,
  );
}

function parseUserResponse(
  userData: Awaited<ReturnType<typeof api.getMe>>,
): User {
  return {
    id: userData.id,
    phone_number: userData.phone_number ?? null,
    email: userData.email ?? null,
    is_verified: userData.is_verified,
    auth_provider: userData.auth_provider ?? 'phone',
    has_password: userData.has_password !== false,
    needs_signin_email: userData.needs_signin_email === true,
    google_connected: userData.google_connected ?? false,
    apple_connected: userData.apple_connected ?? false,
    profile_is_private: userData.profile_is_private ?? false,
    show_game_history: userData.show_game_history ?? false,
    deletion_scheduled_at: userData.deletion_scheduled_at ?? null,
    moderation_status: userData.moderation_status ?? 'active',
    moderation_expires_at: userData.moderation_expires_at ?? null,
    moderation_case_id: userData.moderation_case_id ?? null,
    interaction_restricted_until: userData.interaction_restricted_until ?? null,
    interaction_restriction_case_id:
      userData.interaction_restriction_case_id ?? null,
  };
}

const UNAUTHENTICATED_STATE: AuthState = {
  user: null,
  isLoading: false,
  isAuthenticated: false,
  profileComplete: false,
  isNewUser: false,
};

/** Local privacy state is immediate; native and remote cleanup are bounded. */
const LOCAL_CLEANUP_DEADLINE_MS = 2_000;
const REMOTE_LOGOUT_DEADLINE_MS = 5_000;

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export default function AuthProvider({
  children,
}: AuthProviderProps): React.ReactNode {
  const [state, setState] = useState<AuthState>({
    user: null,
    isLoading: true,
    isAuthenticated: false,
    profileComplete: false,
    isNewUser: false,
  });
  const { pending, remember } = usePendingEmail();
  const pendingSignup = pending?.intent === 'signup' ? pending : null;
  const pendingLogin = pending?.intent === 'login' ? pending : null;
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [restoreFailed, setRestoreFailed] = useState(false);

  const router = useRouter();
  const queryClient = useQueryClient();
  const rootNavigationState = useRootNavigationState();
  const segments = useSegments() as string[];
  const inviteReturnToken = useRef<string | null>(null);
  const startInviteAuth = useCallback((token: string, mode: 'signup' | 'login') => {
    void recordInviteProgress(token, 'started');
    inviteReturnToken.current = token;
    router.replace(mode === 'signup' ? routes.signup() : routes.login());
  }, [router]);
  const stateRef = useRef(state);
  const operationRevisionRef = useRef(0);
  const credentialOwnerRevisionRef = useRef(0);
  const transitionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const logoutInFlightRef = useRef<Promise<void> | null>(null);

  const publishState = useCallback((nextState: AuthState) => {
    // Synchronize the pseudonymous diagnostic identity before publishing the
    // new app identity so no error can be attributed to the previous account.
    setTelemetryUser(nextState.user?.id ?? null);
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  const beginAuthOperation = useCallback((): number => {
    operationRevisionRef.current += 1;
    return operationRevisionRef.current;
  }, []);

  const isCurrentOperation = useCallback(
    (revision: number): boolean => operationRevisionRef.current === revision,
    [],
  );

  const enqueueTransition = useCallback(
    <T,>(work: () => Promise<T>): Promise<T> => {
      const result = transitionQueueRef.current
        .catch(() => undefined)
        .then(work);
      transitionQueueRef.current = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    [],
  );

  const cancelQueryWork = useCallback(async (): Promise<void> => {
    await settleWithin(queryClient.cancelQueries(), LOCAL_CLEANUP_DEADLINE_MS);
  }, [queryClient]);

  const fetchProfileComplete = useCallback(
    async (userId: number): Promise<boolean> => {
      try {
        const player = await queryClient.fetchQuery(playerQueries.me(userId));
        return isProfileComplete(player);
      } catch {
        return false;
      }
    },
    [queryClient],
  );

  const clearCacheAndPublish = useCallback(
    (nextState: AuthState): void => {
      // Clear both caches in the same synchronous turn as identity publication
      // so outgoing query observers cannot refetch between those operations.
      // In-flight mutations are protected separately by user-scoped keys and
      // conditional cache-update functions; TanStack mutations are not cancellable.
      queryClient.clear();
      publishState(nextState);
    },
    [publishState, queryClient],
  );

  const commitUnauthenticated = useCallback(
    (revision: number, clearTokens: boolean): Promise<boolean> => {
      if (!isCurrentOperation(revision)) return Promise.resolve(false);

      // Invalidate every pending durable credential activation before any
      // logout/account-switch cleanup can suspend.
      credentialOwnerRevisionRef.current += 1;

      // These operations retire in-memory state synchronously before their
      // native adapters can suspend. They must not hold private UI onscreen.
      void cancelQueryWork();
      void settleWithin(markAuthRetired(), LOCAL_CLEANUP_DEADLINE_MS);
      if (clearTokens) {
        void settleWithin(api.clearAuthTokens(), LOCAL_CLEANUP_DEADLINE_MS);
      }
      void Notifications.setBadgeCountAsync(0).catch(() => undefined);
      clearCacheAndPublish(UNAUTHENTICATED_STATE);
      return Promise.resolve(true);
    },
    [cancelQueryWork, clearCacheAndPublish, isCurrentOperation],
  );

  const prepareAuthentication = useCallback(
    async (revision: number): Promise<boolean> => {
      if (!isCurrentOperation(revision)) return false;
      if (!stateRef.current.isAuthenticated) {
        // Detached cleanup belongs to the prior identity, not the next one.
        logoutInFlightRef.current = null;
        return true;
      }

      // Start cleanup with account A's credentials, then retire its local
      // identity and caches before account B can install credentials.
      void settleWithin(retirePushInstallation(), REMOTE_LOGOUT_DEADLINE_MS);
      void settleWithin(api.logoutCurrentSession(), REMOTE_LOGOUT_DEADLINE_MS);
      return commitUnauthenticated(revision, true);
    },
    [commitUnauthenticated, isCurrentOperation],
  );

  const completeAuthentication = useCallback(
    async (revision: number, response: AuthResponse, emailVerified = false): Promise<void> => {
      const parsed = parseAuthResponse(response);
      let credentialOwnerRevision: number | null = null;
      const installed = await enqueueTransition(async () => {
        if (!isCurrentOperation(revision)) return false;
        await cancelQueryWork();
        if (!isCurrentOperation(revision)) return false;
        // Retire every previous identity before installing the new credential.
        // The player request below then becomes the first entry for this user.
        queryClient.clear();
        credentialOwnerRevisionRef.current += 1;
        credentialOwnerRevision = credentialOwnerRevisionRef.current;
        // In-memory credentials install before native persistence. Bound the
        // latter so a stalled old storage mutation cannot block account B.
        const persistence = api.setAuthTokens(
          response.access_token,
          response.refresh_token,
        );
        const activateIfCurrent = () => {
          if (
            credentialOwnerRevision == null ||
            credentialOwnerRevisionRef.current !== credentialOwnerRevision
          ) {
            return;
          }
          void settleWithin(
            activatePersistedAuth(),
            LOCAL_CLEANUP_DEADLINE_MS,
          );
        };
        const persisted = await completesWithin(
          persistence,
          LOCAL_CLEANUP_DEADLINE_MS,
        );
        if (persisted) {
          activateIfCurrent();
        } else {
          // Native persistence may complete after the UI deadline. Activate
          // its retirement marker only while this remains the current auth
          // generation; an obsolete account must never undo a newer logout.
          void persistence.then(
            activateIfCurrent,
            () => undefined,
          );
        }
        return isCurrentOperation(revision);
      });
      if (!installed) return;

      let identityData: Awaited<ReturnType<typeof api.getMe>>;
      try {
        identityData = await api.getMe();
      } catch (error) {
        await commitUnauthenticated(revision, true);
        throw error;
      }
      if (!isCurrentOperation(revision)) return;
      const identity = parseUserResponse(identityData);
      const profileComplete = identity.moderation_status === 'active'
        ? await fetchProfileComplete(identity.id)
        : true;

      await enqueueTransition(async () => {
        if (!isCurrentOperation(revision)) return;
        if (inviteReturnToken.current && identity.is_verified) {
          void recordInviteProgress(inviteReturnToken.current, emailVerified ? 'email_verified' : 'authenticated');
        }
        remember(null);
        // Keep the player query populated so the first authenticated screen
        // reads the same snapshot used to decide profile completeness.
        publishState({
          user: identity,
          isLoading: false,
          isAuthenticated: true,
          profileComplete,
          isNewUser: parsed.isNewUser,
        });
      });
    },
    [
      cancelQueryWork,
      commitUnauthenticated,
      enqueueTransition,
      fetchProfileComplete,
      isCurrentOperation,
      publishState,
      remember,
      queryClient,
    ],
  );

  // Refresh-token exhaustion is an authentication transition, not only a
  // transport error. The API client emits after it has invalidated credentials.
  useEffect(() => {
    return api.onAuthInvalidated(() => {
      const revision = beginAuthOperation();
      void settleWithin(retirePushInstallation(), REMOTE_LOGOUT_DEADLINE_MS);
      void commitUnauthenticated(revision, false);
    });
  }, [beginAuthOperation, commitUnauthenticated]);

  // -----------------------------------------------------------------------
  // Session restore on mount
  // -----------------------------------------------------------------------
  useEffect(() => {
    async function loadSession() {
      const revision = beginAuthOperation();
      try {
        const retired = await settleWithin(
          isAuthRetired(),
          LOCAL_CLEANUP_DEADLINE_MS,
        );
        if (!isCurrentOperation(revision)) return;
        if (retired === true) {
          await commitUnauthenticated(revision, true);
          return;
        }
        if (retired !== false) throw new Error('Saved sign-in is temporarily unavailable');
        const stored = await settleWithin(
          api.getStoredTokens(),
          LOCAL_CLEANUP_DEADLINE_MS,
        );
        if (!isCurrentOperation(revision)) return;
        if (!stored) throw new Error('Saved sign-in is temporarily unavailable');
        const accessToken = stored?.accessToken;
        if (!accessToken && !stored.refreshToken) {
          await commitUnauthenticated(revision, false);
          return;
        }

        const userData = await api.getMe();
        if (!isCurrentOperation(revision)) return;
        const user = parseUserResponse(userData);

        const cachePrepared = await enqueueTransition(async () => {
          if (!isCurrentOperation(revision)) return false;
          await cancelQueryWork();
          if (!isCurrentOperation(revision)) return false;
          queryClient.clear();
          return true;
        });
        if (!cachePrepared) return;

        const profileComplete = user.moderation_status === 'active'
          ? await fetchProfileComplete(user.id)
          : true;
        if (!isCurrentOperation(revision)) return;

        await enqueueTransition(async () => {
          if (!isCurrentOperation(revision)) return;
          publishState({
            user,
            isLoading: false,
            isAuthenticated: true,
            profileComplete,
            isNewUser: false,
          });
        });
      } catch (error) {
        if (isCurrentOperation(revision)) {
          if ((error as { response?: { status?: number } })?.response?.status === 401) {
            await commitUnauthenticated(revision, true);
          } else {
            setRestoreFailed(true);
          }
        }
      }
    }
    void loadSession();
  }, [
    beginAuthOperation,
    cancelQueryWork,
    commitUnauthenticated,
    enqueueTransition,
    fetchProfileComplete,
    isCurrentOperation,
    publishState,
    queryClient,
    restoreAttempt,
  ]);

  // -----------------------------------------------------------------------
  // Route guard
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (state.isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inAccountGroup = segments[0] === '(account)';
    const inInvite = segments[0] === '(stack)' && segments[1] === 'invite' && segments[2] === '[token]';
    // Expo can wrap the application's Stack in its generated __root route.
    const appStack = rootNavigationState.routes.find((route) => route.name === '__root')?.state
      ?? rootNavigationState;
    const hasPrivateInviteHistory = appStack.routes.some((route, index) => {
      const currentIndex = appStack.index ?? 0;
      if (index > currentIndex) return false;
      if (route.name === '(stack)') {
        // An older stack with unknown contents must also be cleared on logout.
        return route.state?.routes.some((screen) => screen.name !== 'invite/[token]')
          ?? (index < currentIndex);
      }
      return index < currentIndex && route.name !== '(auth)' && route.name !== 'index';
    });
    const inMyGames = segments[0] === '(stack)' && segments[1] === 'my-games';
    const inPublicInvite = inInvite && !hasPrivateInviteHistory;
    const inOnboarding = inAuthGroup && segments[1] === 'onboarding';
    const accountRestricted = state.user?.moderation_status === 'suspended' ||
      state.user?.moderation_status === 'banned';

    if (!inAuthGroup || segments[1] === 'welcome' || accountRestricted) {
      inviteReturnToken.current = null;
    }

    if (!state.isAuthenticated && !inAuthGroup && !inPublicInvite) {
      // The root Stack (app/_layout.tsx) keeps (tabs) and (stack) history
      // around so pushed detail screens share back-history with tabs. That
      // means a plain `replace` here only swaps the focused (auth) entry —
      // the previous user's (tabs) screen stays underneath in root-stack
      // history, so Android hardware back (or an edge swipe) from Welcome
      // would pop back into the authenticated app and flash their data.
      // Dismiss the retained (tabs)/(stack) history first so the root stack
      // ends up with just the (auth) entry. Covers both explicit logout and
      // any auth-expiry path, since both flow through this same guard.
      if (
        appStack.type === 'stack' && appStack.routes.length > 1 &&
        appStack.routes.some((route) => route.name === '(stack)') &&
        router.canDismiss()
      ) {
        router.dismissAll();
      }
      router.replace(routes.welcome());
    } else if (state.isAuthenticated && accountRestricted && !inAccountGroup) {
      router.replace(routes.accountRestricted());
    } else if (state.isAuthenticated && inAuthGroup && inviteReturnToken.current) {
      router.replace(routes.invite(encodeURIComponent(inviteReturnToken.current)));
    } else if (state.isAuthenticated && !accountRestricted && inAccountGroup) {
      router.replace(routes.home());
    } else if (
      state.isAuthenticated &&
      state.isNewUser &&
      !state.profileComplete &&
      !inOnboarding && !inInvite && !inMyGames
    ) {
      router.replace(routes.onboarding());
    } else if (
      state.isAuthenticated &&
      inAuthGroup &&
      (state.profileComplete || (!state.isNewUser && !inOnboarding))
    ) {
      router.replace(routes.home());
    }
  }, [
    state.isAuthenticated,
    state.isLoading,
    state.profileComplete,
    state.isNewUser,
    state.user?.moderation_status,
    segments,
    rootNavigationState,
    router,
  ]);

  // -----------------------------------------------------------------------
  // Auth actions
  // -----------------------------------------------------------------------

  const login = useCallback(
    async (params: LoginWithEmailParams | LoginWithPhoneParams) => {
      const revision = beginAuthOperation();
      if (!(await prepareAuthentication(revision))) return;
      const credentials =
        'email' in params
          ? { email: params.email, password: params.password }
          : { phone_number: params.phoneNumber, password: params.password };

      const data = await api.login(credentials);
      await completeAuthentication(revision, {
        ...data,
        is_new_user: false,
      });
    },
    [beginAuthOperation, completeAuthentication, prepareAuthentication],
  );

  const sendLoginCode = useCallback(async (phoneNumber: string) => {
    await api.sendVerification(phoneNumber);
  }, []);

  const loginWithSms = useCallback(async (phoneNumber: string, code: string) => {
    const revision = beginAuthOperation();
    if (!(await prepareAuthentication(revision))) return;
    const data = await api.smsLogin(phoneNumber, code);
    await completeAuthentication(revision, { ...data, is_new_user: false });
  }, [beginAuthOperation, completeAuthentication, prepareAuthentication]);

  const signup = useCallback(async (params: SignupParams) => {
    // The signup call now returns a pending-verification response for the
    // email/phone-only branches; session state is not authenticated yet.
    // The verifyEmail/verifyPhone call is what ultimately authenticates.
    remember(null);
    const response = await api.signup({
      ...(!params.phoneNumber && { verification_link: 'app' as const }),
      email: params.email,
      phone_number: params.phoneNumber || undefined,
      password: params.password,
      first_name: params.firstName,
      last_name: params.lastName,
      eligibility_token: params.eligibilityToken,
    });
    if (params.email && response.browser_key) {
      remember({ email: params.email, key: response.browser_key, intent: 'signup', invite: inviteReturnToken.current });
    }
  }, [remember]);

  const resendSignupEmail = useCallback(async (email: string) => {
    await api.sendEmailVerification(email);
    if (pendingSignup?.email === email) remember(pendingSignup);
  }, [pendingSignup, remember]);

  const requestEmailLogin = useCallback(async (email: string) => {
    const response = await api.requestEmailLogin(email);
    if (stateRef.current.isAuthenticated) return;
    remember({ email, key: response.browser_key, intent: 'login', invite: inviteReturnToken.current });
  }, [remember]);

  const verifyEmailLogin = useCallback(async (proof: string) => {
    if (!pendingLogin || pendingLogin.expires <= Date.now() || stateRef.current.isAuthenticated) {
      throw new Error('Request a new sign-in email.');
    }
    const revision = beginAuthOperation();
    if (!(await prepareAuthentication(revision))) return;
    const data = await api.verifyEmailLogin(pendingLogin.email, proof, pendingLogin.key);
    if (!isCurrentOperation(revision)) return;
    inviteReturnToken.current = pendingLogin.invite;
    await completeAuthentication(revision, data, true);
  }, [beginAuthOperation, completeAuthentication, isCurrentOperation, pendingLogin, prepareAuthentication]);

  const loginWithGoogle = useCallback(
    async (idToken: string, eligibilityToken?: string) => {
      const revision = beginAuthOperation();
      if (!(await prepareAuthentication(revision))) return;
      const data = eligibilityToken
        ? await api.googleAuth(idToken, eligibilityToken)
        : await api.googleAuth(idToken);
      await completeAuthentication(revision, data);
    },
    [beginAuthOperation, completeAuthentication, prepareAuthentication],
  );

  const loginWithApple = useCallback(
    async (credential: { readonly idToken: string; readonly authorizationCode: string }) => {
      const revision = beginAuthOperation();
      if (!(await prepareAuthentication(revision))) return;
      const data = await api.appleAuth(credential);
      await completeAuthentication(revision, data);
    },
    [beginAuthOperation, completeAuthentication, prepareAuthentication],
  );

  const verifyPhone = useCallback(
    async (phoneNumber: string, code: string) => {
      const revision = beginAuthOperation();
      if (!(await prepareAuthentication(revision))) return;
      const data = await api.verifyPhone(phoneNumber, code);
      await completeAuthentication(revision, data);
    },
    [beginAuthOperation, completeAuthentication, prepareAuthentication],
  );

  const verifyEmail = useCallback(
    async (email: string, code: string) => {
      const isLink = /^[A-Za-z0-9_-]{43}$/.test(code);
      const key = pendingSignup?.email === email ? pendingSignup.key : undefined;
      if (isLink && (!key || stateRef.current.isAuthenticated)) {
        throw new Error('Return to the app where you signed up and enter the email code.');
      }
      const revision = beginAuthOperation();
      if (!(await prepareAuthentication(revision))) return;
      const data = isLink
        ? await api.verifyEmail(email, code, key)
        : await api.verifyEmail(email, code);
      if (!isCurrentOperation(revision)) return;
      if (key && pendingSignup) inviteReturnToken.current = pendingSignup.invite;
      await completeAuthentication(revision, data, true);
    },
    [beginAuthOperation, completeAuthentication, isCurrentOperation, prepareAuthentication, pendingSignup],
  );

  const logout = useCallback(async () => {
    remember(null);
    inviteReturnToken.current = null;
    if (logoutInFlightRef.current != null) return;
    if (!stateRef.current.isAuthenticated && !stateRef.current.isLoading) return;

    const revision = beginAuthOperation();
    const remoteCleanup = Promise.all([
      settleWithin(retirePushInstallation(), REMOTE_LOGOUT_DEADLINE_MS),
      settleWithin(api.logoutCurrentSession(), REMOTE_LOGOUT_DEADLINE_MS),
    ]).then(() => undefined);
    logoutInFlightRef.current = remoteCleanup;

    await commitUnauthenticated(revision, true);
    void remoteCleanup.finally(() => {
      if (logoutInFlightRef.current === remoteCleanup) {
        logoutInFlightRef.current = null;
      }
    });
  }, [beginAuthOperation, commitUnauthenticated, remember]);

  const rotateSessionTokens = useCallback(
    async (accessToken: string, refreshToken: string): Promise<boolean> => {
      const revision = beginAuthOperation();
      try {
        const installed = await enqueueTransition(async () => {
          if (!isCurrentOperation(revision) || !stateRef.current.isAuthenticated) {
            return false;
          }
          await api.setAuthTokens(accessToken, refreshToken);
          return isCurrentOperation(revision);
        });
        if (installed) return true;
      } catch {
        // A partial credential write is unsafe; retire both tokens and all
        // private cached data through the normal auth transition below.
      }
      await commitUnauthenticated(revision, true);
      return false;
    },
    [
      beginAuthOperation,
      commitUnauthenticated,
      enqueueTransition,
      isCurrentOperation,
    ],
  );

  const setProfileComplete = useCallback(
    (complete: boolean) => {
      const nextState = { ...stateRef.current, profileComplete: complete };
      publishState(nextState);
    },
    [publishState],
  );

  const refreshUser = useCallback(async () => {
    const revision = operationRevisionRef.current;
    const activeUserId = stateRef.current.user?.id;
    const userData = await api.getMe();
    if (
      !isCurrentOperation(revision) ||
      activeUserId == null ||
      stateRef.current.user?.id !== activeUserId ||
      userData.id !== activeUserId
    ) {
      return;
    }
    const user = parseUserResponse(userData);
    publishState({ ...stateRef.current, user });
  }, [isCurrentOperation, publishState]);

  const publishResolvedIdentity = useCallback(
    (
      identity: Awaited<ReturnType<typeof api.getMe>>,
      profileComplete: boolean,
    ) => {
      publishState({
        user: parseUserResponse(identity),
        isLoading: false,
        isAuthenticated: true,
        profileComplete,
        isNewUser: false,
      });
    },
    [publishState],
  );

  const publishUnauthenticated = useCallback(() => {
    clearCacheAndPublish(UNAUTHENTICATED_STATE);
  }, [clearCacheAndPublish]);

  const clearQueryCache = useCallback(() => {
    queryClient.clear();
  }, [queryClient]);

  // Production builds resolve this hook to an inert stub before Metro walks
  // the dependency graph, so its implementation is absent from bytecode.
  const developmentAuthExtension = useDevelopmentAuthExtension({
    beginOperation: beginAuthOperation,
    prepareAuthentication,
    enqueueTransition,
    isCurrentOperation,
    cancelQueryWork,
    clearQueryCache,
    fetchProfileComplete,
    publishIdentity: publishResolvedIdentity,
    publishUnauthenticated,
  });

  // -----------------------------------------------------------------------
  // Context value
  // -----------------------------------------------------------------------

  const value: AuthContextValue = {
    ...state,
    startInviteAuth,
    login,
    sendLoginCode,
    loginWithSms,
    signup,
    loginWithGoogle,
    loginWithApple,
    ...developmentAuthExtension,
    verifyPhone,
    resendSignupEmail,
    requestEmailLogin,
    verifyEmailLogin,
    pendingLoginEmail: pendingLogin?.email ?? null,
    pendingSignupEmail: pendingSignup?.email ?? null,
    verifyEmail,
    logout,
    rotateSessionTokens,
    setProfileComplete,
    refreshUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {restoreFailed && state.isLoading ? (
        <SessionRestoreNotice
          onRetry={() => { setRestoreFailed(false); setRestoreAttempt(attempt => attempt + 1); }}
          onSignOut={() => { void logout(); }}
        />
      ) : children}
    </AuthContext.Provider>
  );
}
