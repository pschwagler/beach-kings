import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
/**
 * Data hook for the League Detail orchestrator screen.
 *
 * Fetches the top-level league detail (name, role, stats summary) and
 * manages the active tab state for the segment bar.
 *
 * Non-members (visitors — `user_role == null`) get a lean view: only the
 * Standings and Info tabs are visible (Standings is further hidden for
 * visitors of a *private* league, since the backend 403s that request), and
 * a Join CTA lets them either join an open league directly or request to
 * join an invite-only one. The active tab is clamped to the visible set so
 * a visitor never lands on a hidden tab.
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import type { LeagueDetail, LeaguePicture } from "@beach-kings/shared";
import { api } from "@/lib/api";
import { leagueKeys } from "./leagueKeys";
import {
  getPendingLeagueInvites,
  leagueQueries,
  getLeagueLiveSessionId,
  useLeagueInviteResponses,
} from "@/features/leagues";
import { useLeaguePicture } from "@/features/leagues/useLeaguePicture";
import { routes, type LeagueTab } from "@/lib/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { getQueryErrorPresentation } from "@/infrastructure/query/retryPolicy";

export type LeagueDetailTab = LeagueTab;

const LEAGUE_DETAIL_TABS: readonly LeagueDetailTab[] = [
  "games",
  "standings",
  "chat",
  "signups",
  "info",
];

export function normalizeLeagueDetailTab(
  raw: string | string[] | undefined,
): LeagueDetailTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return LEAGUE_DETAIL_TABS.includes(value as LeagueDetailTab)
    ? value as LeagueDetailTab
    : "games";
}

/** Tabs a non-member visitor may see. */
const VISITOR_TABS: readonly LeagueDetailTab[] = ["standings", "info"];
/**
 * Tabs a member/admin may see.
 *
 * 'signups' is intentionally omitted for now: the feature depends on a season +
 * weekly schedule, which can only be created by an admin on web (there is no
 * mobile create-season/schedule path), so the tab only ever renders an empty
 * "No Upcoming Events" state on mobile. The tab component, route, and type are
 * left intact — re-enable by adding 'signups' back here.
 */
const MEMBER_TABS: readonly LeagueDetailTab[] = [
  "games",
  "standings",
  "chat",
  "info",
];

export interface UseLeagueDetailScreenResult {
  readonly leagueId: number | string;
  readonly detail: LeagueDetail | null;
  readonly picture: LeaguePicture | undefined;
  readonly pictureManagement: ReturnType<typeof useLeaguePicture>;
  readonly liveSessionId: number | null;
  readonly isSessionActionReady: boolean;
  readonly isSessionActionError: boolean;
  readonly onRetrySessionAction: () => void;
  /** Undefined means failed, superseded, or already pending; null means create. */
  readonly onResolveSessionAction: () => Promise<number | null | undefined>;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly errorTitle: string;
  readonly errorDescription: string;
  readonly activeTab: LeagueDetailTab;
  readonly onSetTab: (tab: LeagueDetailTab) => void;
  readonly onPressPlayer: (playerId: number | string) => void;
  /** True when the caller is not a member of this league. */
  readonly isVisitor: boolean;
  /** The tab keys the caller is allowed to see, in display order. */
  readonly visibleTabs: readonly LeagueDetailTab[];
  /** True when a visitor can directly join (open league). */
  readonly canJoinDirectly: boolean;
  /** True when a visitor can request to join (invite-only league, no pending request). */
  readonly canRequestToJoin: boolean;
  /** True when a visitor already has a pending join request. */
  readonly hasPendingRequest: boolean;
  /** True when a visitor is looking at an invite-only league. */
  readonly isInviteOnly: boolean;
  /** Directly join an open league. */
  readonly onJoinLeague: () => Promise<void>;
  /** True while a direct join is in flight. */
  readonly isJoiningLeague: boolean;
  /** Send a request-to-join for an invite-only league. */
  readonly onRequestToJoin: () => Promise<void>;
  /** True while a request-to-join is in flight. */
  readonly isRequestingToJoin: boolean;
  /** True when this visitor has a pending invitation to this league. */
  readonly hasLeagueInvitation: boolean;
  /** True while the invitation is being accepted or declined. */
  readonly isRespondingToInvitation: boolean;
  readonly onAcceptInvitation: () => Promise<void>;
  readonly onDeclineInvitation: () => Promise<void>;
}

/**
 * Returns data and handlers for the League Detail screen orchestrator.
 */
export function useLeagueDetailScreen(
  leagueId: number | string,
  initialTab: LeagueDetailTab = "games",
): UseLeagueDetailScreenResult {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const [rawActiveTab, setActiveTab] = useState<LeagueDetailTab>(initialTab);
  const [isRequestingToJoin, setIsRequestingToJoin] = useState(false);
  const [isJoiningLeague, setIsJoiningLeague] = useState(false);

  const detailQuery = useQuery(leagueQueries.detail(userId, leagueId));
  const receivedInvitesQuery = useQuery(
    leagueQueries.receivedInvites(userId),
  );
  const inviteResponses = useLeagueInviteResponses(userId);

  const detail = detailQuery.data ?? null;
  const canViewPicture = userId > 0 && !shouldShowQueryError(detailQuery)
    && (detail?.user_role === "admin" || detail?.user_role === "member");
  const pictureManagement = useLeaguePicture(
    userId, Number(leagueId), canViewPicture && detail?.user_role === "admin", canViewPicture,
  );
  const pictureQuery = pictureManagement.query;
  useFocusEffect(useCallback(() => {
    if (canViewPicture) {
      void queryClient.invalidateQueries(
        { queryKey: leagueKeys.picture(userId, leagueId), exact: true },
        { cancelRefetch: false },
      );
    }
  }, [canViewPicture, leagueId, queryClient, userId]));
  const sessionsQuery = useQuery(leagueQueries.sessions(userId, leagueId,
    detail?.user_role === 'admin' || detail?.user_role === 'member'));
  const liveSessionId = getLeagueLiveSessionId(sessionsQuery.data);
  const [isResolvingSessionAction, setIsResolvingSessionAction] = useState(false);
  const actionOwner = useRef({ userId, leagueId, active: true, pending: false });
  if (actionOwner.current.userId !== userId || actionOwner.current.leagueId !== leagueId) {
    actionOwner.current.active = false;
    actionOwner.current = { userId, leagueId, active: true, pending: false };
  }
  const canRecordRef = useRef(false);
  canRecordRef.current = detail?.user_role === 'admin' || detail?.user_role === 'member';
  useEffect(() => {
    const owner = actionOwner.current;
    owner.active = true;
    setIsResolvingSessionAction(false);
    return () => { owner.active = false; };
  }, [userId, leagueId]);

  const onResolveSessionAction = useCallback(async (): Promise<number | null | undefined> => {
    const owner = actionOwner.current;
    if (!owner.active || owner.pending || owner.userId !== userId || owner.leagueId !== leagueId
      || !canRecordRef.current || userId <= 0) return undefined;
    // staleTime is not a refresh timer: another member may have opened or
    // submitted a session while this screen stayed mounted. Resolve at action time.
    owner.pending = true;
    setIsResolvingSessionAction(true);
    try {
      const sessions = await queryClient.fetchQuery({
        ...leagueQueries.sessions(userId, leagueId), staleTime: 0,
      });
      if (!owner.active || owner !== actionOwner.current || !canRecordRef.current) return undefined;
      return getLeagueLiveSessionId(sessions);
    } catch {
      // Query owns the error; the gold action exposes its explicit retry state.
      return undefined;
    } finally {
      owner.pending = false;
      if (owner.active && owner === actionOwner.current) setIsResolvingSessionAction(false);
    }
  }, [userId, leagueId, queryClient]);
  const detailError = getQueryErrorPresentation(detailQuery.error, "League");

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, leagueId]);

  // A visitor is anyone with no membership role. While the detail is still
  // loading we treat the caller as a member so the full tab set is assumed
  // (the screen shows a spinner until the role is known either way).
  const isVisitor = detail != null && detail.user_role == null;
  const numericLeagueId = Number(leagueId);
  const invitation = getPendingLeagueInvites(receivedInvitesQuery.data).find(
    (invite) => invite.league_id === numericLeagueId,
  );
  const isRespondingToInvitation =
    inviteResponses.respondingIds.has(numericLeagueId);
  // Keep the invitation treatment mounted while its optimistic cache removal
  // is in flight. Accept then refreshes detail before the response settles.
  const hasLeagueInvitation =
    isVisitor && (invitation != null || isRespondingToInvitation);
  // A visitor of a PRIVATE league can't see Standings — the backend 403s
  // that request for non-members. Public leagues intentionally allow
  // visitors to browse Standings, so only strip the tab when is_public is
  // known to be false (never for the still-loading/undefined case).
  const visitorTabs =
    isVisitor && detail?.is_public === false
      ? VISITOR_TABS.filter((tab) => tab !== "standings")
      : VISITOR_TABS;
  const visibleTabs = isVisitor ? visitorTabs : MEMBER_TABS;

  // Clamp the active tab to the visible set so a visitor never lands on a
  // hidden tab (e.g. the default 'games' tab they cannot see).
  const activeTab = visibleTabs.includes(rawActiveTab)
    ? rawActiveTab
    : visibleTabs[0];

  const onSetTab = useCallback((tab: LeagueDetailTab) => {
    setActiveTab(tab);
  }, []);

  const onPressPlayer = useCallback(
    (playerId: number | string) => {
      router.push(routes.player(playerId) as never);
    },
    [router],
  );

  const hasPendingRequest = detail?.has_pending_request ?? false;
  const isInviteOnly = isVisitor && detail?.access_type === "invite_only";
  const canJoinDirectly = false;
  const canRequestToJoin =
    isVisitor &&
    detail?.access_type === "open" &&
    !hasPendingRequest &&
    detail.join_request_status !== "rejected";

  const onRequestToJoin = useCallback(async (): Promise<void> => {
    setIsRequestingToJoin(true);
    // Optimistically reflect the pending request so the CTA flips immediately.
    queryClient.setQueryData<LeagueDetail>(
      leagueKeys.detail(userId, leagueId),
      (old) => (old ? { ...old, has_pending_request: true } : old),
    );
    try {
      await api.requestToJoinLeague(Number(leagueId));
      // The optimistic flag already reflects this screen's server state — no
      // detail refetch needed on the happy path. The Find Leagues list still
      // caches this league's `user_status` ('none' → 'requested') under its
      // own key, so invalidate it or the search results stay stale.
      void queryClient.invalidateQueries({
        queryKey: leagueKeys.findRoot(userId),
      });
    } catch (err) {
      // Roll back the optimistic flag on failure, then reconcile with the
      // server in case the request actually landed despite the client error.
      queryClient.setQueryData<LeagueDetail>(
        leagueKeys.detail(userId, leagueId),
        (old) => (old ? { ...old, has_pending_request: false } : old),
      );
      void queryClient.invalidateQueries({
        queryKey: leagueKeys.detail(userId, leagueId),
      });
      throw err;
    } finally {
      setIsRequestingToJoin(false);
    }
  }, [queryClient, leagueId, userId]);

  const onJoinLeague = useCallback(async (): Promise<void> => {
    setIsJoiningLeague(false);
  }, []);

  const onAcceptInvitation = useCallback(
    () => inviteResponses.onAccept(numericLeagueId),
    [inviteResponses, numericLeagueId],
  );
  const onDeclineInvitation = useCallback(
    () => inviteResponses.onDecline(numericLeagueId),
    [inviteResponses, numericLeagueId],
  );

  return {
    liveSessionId,
    isSessionActionReady: sessionsQuery.isSuccess && !isResolvingSessionAction,
    isSessionActionError: sessionsQuery.isError && !isResolvingSessionAction,
    onResolveSessionAction,
    onRetrySessionAction: () => { void sessionsQuery.refetch(); },
    leagueId,
    detail,
    picture: canViewPicture && !shouldShowQueryError(pictureQuery) ? pictureQuery.data : undefined,
    pictureManagement,
    isLoading: detailQuery.isLoading,
    isError: shouldShowQueryError(detailQuery),
    errorTitle: detailError.title,
    errorDescription: detailError.description,
    activeTab,
    onSetTab,
    onPressPlayer,
    isVisitor,
    visibleTabs,
    canJoinDirectly,
    canRequestToJoin,
    hasPendingRequest,
    isInviteOnly,
    onJoinLeague,
    isJoiningLeague,
    onRequestToJoin,
    isRequestingToJoin,
    hasLeagueInvitation,
    isRespondingToInvitation,
    onAcceptInvitation,
    onDeclineInvitation,
  };
}
