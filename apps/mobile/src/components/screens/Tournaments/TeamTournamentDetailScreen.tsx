import { poolsWithPlayoffTies } from "@beach-kings/shared";
/** One event identity across Today, schedule, standings, bracket and teams. */

import { confirmTournamentCancellation } from "./confirmTournamentCancellation";
import React, { useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  TeamTournament,
  TeamTournamentFixture,
} from "@beach-kings/shared";

import AppText from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import TopNav from "@/components/ui/TopNav";
import { ShareIcon } from "@/components/ui/icons";
import { usePaletteColors } from "@/theme/usePaletteColors";
import { useAuth } from "@/contexts/AuthContext";
import {
  useAdvanceTournament,
  useCompleteTournament,
  useCancelTournament,
  useResolveTournamentTie,
  useStartTournament,
} from "@/features/tournaments/mutations";
import {
  organizerActionCopy,
  organizerProgress,
} from "@/features/tournaments/organizer";
import { tournamentQueries } from "@/features/tournaments/queries";
import TournamentScoreSheet from "./TournamentScoreSheet";
import { useTournamentLiveSubscription } from "@/features/tournaments/useTournamentLiveSubscription";
import { routes } from "@/lib/navigation";
import TournamentDetailsSheet from "./TournamentDetailsSheet";
import TournamentOverview from "./TournamentOverview";
import TournamentManageSheet from "./TournamentManageSheet";
import TournamentOrganizerPanel from "./TournamentOrganizerPanel";
import {
  TournamentSchedule,
  TournamentStandings,
  TournamentBracket,
  TournamentTeams,
} from "./TournamentCompetitionViews";

type Tab = "Today" | "Schedule" | "Standings" | "Bracket" | "Teams";
const TABS: readonly Tab[] = [
  "Today",
  "Schedule",
  "Standings",
  "Bracket",
  "Teams",
];

const STATE_LABEL: Record<TeamTournament["state"], string> = {
  READY: "Ready to start",
  POOL_PLAY: "Pool play",
  POOL_REVIEW: "Pool review",
  PLAYOFFS: "Playoffs",
  COMPLETE: "Complete",
  CANCELLED: "Cancelled",
};

function errorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  return "That change could not be saved. Check your connection and try again.";
}

export default function TeamTournamentDetailScreen(): React.ReactNode {
  const { fontScale } = useWindowDimensions();
  const palette = usePaletteColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const id = Number(params.id);
  const { user } = useAuth();
  const query = useQuery(tournamentQueries.detail(user?.id ?? 0, id));
  const start = useStartTournament();
  const advance = useAdvanceTournament();
  const complete = useCompleteTournament();
  const cancel = useCancelTournament();
  const resolveTie = useResolveTournamentTie();
  const [tab, setTab] = useState<Tab>("Today");
  const [poolFilter, setPoolFilter] = useState<number | null>(null);
  const [teamFilter, setTeamFilter] = useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [pendingManagedFixture, setPendingManagedFixture] = useState<number | null>(null);
  const [initialAllMatches, setInitialAllMatches] = useState(false);
  const [initialStandingsPool, setInitialStandingsPool] = useState<number | undefined>();
  const [selectedFixtureId, setSelectedFixtureId] = useState<number | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const selectTab = (next: Tab, pool?: number) => {
    setTab(next);
    if (next !== "Schedule") {
      setPoolFilter(null);
      setTeamFilter(null);
      setInitialAllMatches(false);
    } else if (pool != null) setPoolFilter(pool);
    if (next !== "Standings") setInitialStandingsPool(undefined);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  const event = query.data;
  useTournamentLiveSubscription(
    id,
    Boolean(event && event.state !== "COMPLETE" && event.state !== "CANCELLED"),
  );
  const selectedFixture =
    event?.fixtures.find((fixture) => fixture.id === selectedFixtureId) ?? null;

  const progress = event?.viewer_is_director ? organizerProgress(event) : null;

  const confirmAction = () => {
    const action = progress?.action;
    if (!event || !action) return;
    if (action === "playoffs") {
      setActionError(null);
      setManageOpen(false);
      selectTab("Bracket");
      return;
    }
    const { label, detail } = organizerActionCopy(action);
    const mutation =
      action === "start" ? start : complete;
    Alert.alert(label, detail, [
      { text: "Not yet", style: "cancel" },
      {
        text: label,
        onPress: () => {
          setActionError(null);
          void mutation
            .mutateAsync(event.id)
            .catch((error: unknown) => setActionError(errorMessage(error)));
        },
      },
    ]);
  };

  const confirmCancel = () => {
    if (!event) return;
    confirmTournamentCancellation(event.name, () => {
      setActionError(null);
      void cancel.mutateAsync(event.id).catch((error: unknown) => setActionError(errorMessage(error)));
    });
  };

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <SafeAreaView className="flex-1 bg-page" edges={["top"]}>
        <TopNav title="Tournament" showBack />
        <EmptyState title="Tournament not found" />
      </SafeAreaView>
    );
  }
  if (query.isPending) {
    return (
      <SafeAreaView className="flex-1 bg-page" edges={["top"]}>
        <TopNav title="Tournament" showBack />
        <View className="px-4 pt-5 gap-3">
          <View className="h-24 rounded-xl bg-elevated" />
          <View className="h-16 rounded-xl bg-elevated" />
          <View className="h-40 rounded-xl bg-elevated" />
        </View>
      </SafeAreaView>
    );
  }
  if (!event) {
    return (
      <SafeAreaView className="flex-1 bg-page" edges={["top"]}>
        <TopNav title="Tournament" showBack />
        <EmptyState
          title="Could not load tournament"
          description="Check your connection and try again."
          primaryAction={{
            label: "Try again",
            onPress: () => {
              void query.refetch();
            },
          }}
        />
      </SafeAreaView>
    );
  }

  const busy =
    start.isPending ||
    advance.isPending ||
    complete.isPending ||
    cancel.isPending ||
    resolveTie.isPending;
  const openTeam = (team: number) => {
    setPoolFilter(null);
    setTeamFilter(team);
    selectTab("Schedule");
  };
  const ownSchedule = () => {
    setInitialAllMatches(false);
    setPoolFilter(null);
    setTeamFilter(null);
    selectTab("Schedule");
  };
  const leaveManagement = (navigate: () => void) => {
    setManageOpen(false);
    navigate();
  };

  return (
    <SafeAreaView
      className="flex-1 bg-page"
      edges={["top"]}
      testID="team-tournament-detail"
    >
      <TopNav
        title={event.name}
        showBack
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share tournament"
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={() => {
              void Share.share({
                message: `${event.name}\nhttps://beachleaguevb.com/tournament/${event.id}`,
              }).catch(() =>
                setActionError("Could not open sharing. Please try again."),
              );
            }}
          >
            <ShareIcon size={22} color={palette.textInverse} />
          </Pressable>
        }
      />
      {/* Remeasure scaled text without remounting the score sheet or its draft. */}
      <ScrollView
        key={fontScale}
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        testID="tournament-detail-scroll"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void query.refetch().finally(() => setRefreshing(false));
            }}
          />
        }
        contentContainerStyle={{ paddingBottom: 44 }}
      >
        <View className="border-b border-divider bg-surface px-4 py-2">
          <View className="flex-row items-center justify-between gap-3">
            <AppText className="text-[13px] font-semibold text-brand-teal">
              {STATE_LABEL[event.state]}
            </AppText>
            <Pressable
              accessibilityRole="button"
              testID="tournament-details"
              onPress={() => setDetailsOpen(true)}
              className="min-h-[44px] justify-center px-2"
            >
              <AppText className="text-[14px] font-semibold text-brand-teal">
                Details
              </AppText>
            </Pressable>
          </View>
          {progress?.action === "start" && (
            <>
              <Button
                title={organizerActionCopy("start").label}
                variant="secondary"
                onPress={confirmAction}
                loading={busy}
                disabled={Boolean(progress.blockers?.length)}
                testID="tournament-start"
              />
              {progress.blockers?.map((blocker) => (
                <AppText key={blocker} className="mt-2 text-[13px] text-warning">
                  {blocker}
                </AppText>
              ))}
            </>
          )}
        </View>
        <View
          collapsable={false}
          className="min-h-[50px] bg-surface"
          testID="tournament-tabs"
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="min-h-[50px] border-b border-divider bg-surface"
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 10 }}
          >
            {TABS.map((item) => (
              <Pressable
                key={item}
                testID={`tournament-tab-${item.toLowerCase()}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === item }}
                onPress={() => selectTab(item)}
                className={`min-h-[50px] justify-center px-3 ${tab === item ? "border-b-2 border-brand-gold" : ""}`}
              >
                <AppText
                  className={`text-[13px] font-semibold ${tab === item ? "text-default" : "text-muted"}`}
                >
                  {item}
                </AppText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        {actionError && !manageOpen && (
          <AppText
            accessibilityRole="alert"
            className="mx-4 mt-3 text-[13px] text-danger"
          >
            {actionError}
          </AppText>
        )}
        {event.state === "CANCELLED" && tab !== "Today" && (
          <AppText
            accessibilityRole="alert"
            className="mx-4 mt-3 rounded-xl bg-warning-tint p-3 text-[14px] text-default"
          >
            This tournament has been cancelled. No matches will be played.
          </AppText>
        )}
        {query.isError && (
          <View className="mx-4 mt-3 rounded-xl bg-warning-tint p-3">
            <AppText
              accessibilityRole="alert"
              className="text-[13px] text-default"
            >
              Could not refresh. Showing the last loaded results.
            </AppText>
            <Button
              title="Try again"
              variant="ghost"
              onPress={() => {
                void query.refetch();
              }}
            />
          </View>
        )}

        {tab === "Today" && (
          <TournamentOverview
            event={event}
            onOpen={setSelectedFixtureId}
            onSchedule={ownSchedule}
            onStandings={() => selectTab("Standings")}
            onBracket={() => selectTab("Bracket")}
            organizer={progress && (
              <TournamentOrganizerPanel
                summary={progress.summary}
                onManage={() => {
                  setActionError(null);
                  setManageOpen(true);
                }}
              />
            )}
          />
        )}
        {tab === "Schedule" && (
          <TournamentSchedule
            event={event}
            pool={poolFilter}
            teamFilter={teamFilter}
            initialScope={initialAllMatches ? "all" : undefined}
            onPool={setPoolFilter}
            onTeamFilter={setTeamFilter}
            onOpen={setSelectedFixtureId}
          />
        )}
        {tab === "Standings" && (
          <TournamentStandings
            event={event}
            initialPool={initialStandingsPool}
            onPool={(pool) => {
              setTeamFilter(null);
              selectTab("Schedule", pool);
            }}
            onTeam={openTeam}
            onResolve={async (pool, input) => {
              try {
                return await resolveTie.mutateAsync({ id, pool, input });
              } catch (error) {
                // A concurrent score correction or resolution may have changed who is tied.
                await query.refetch();
                throw error;
              }
            }}
          />
        )}
        {tab === "Bracket" && (
          <TournamentBracket event={event} onOpen={setSelectedFixtureId} busy={advance.isPending}
            onStandings={() => {
              const [pool] = poolsWithPlayoffTies(event);
              setInitialStandingsPool(pool ? Number(pool) : undefined);
              selectTab("Standings");
            }}
            onStart={(matchups) => {
              setActionError(null);
              void advance.mutateAsync({ id: event.id, matchups }).catch((error: unknown) => {
                setActionError(errorMessage(error));
                void query.refetch();
              });
            }} />
        )}
        {tab === "Teams" && (
          <TournamentTeams
            event={event}
            onTeam={openTeam}
            onSeed={() => router.push(routes.seedTournament(event.id))}
          />
        )}
      </ScrollView>
      {detailsOpen && (
        <TournamentDetailsSheet
          event={event}
          visible
          onClose={() => setDetailsOpen(false)}
        />
      )}
      {(manageOpen || pendingManagedFixture != null) && progress && (
        <TournamentManageSheet
          event={event}
          visible={manageOpen}
          progress={progress}
          error={actionError}
          busy={busy}
          onClose={() => setManageOpen(false)}
          onDismiss={() => {
            if (pendingManagedFixture == null) return;
            setSelectedFixtureId(pendingManagedFixture);
            setPendingManagedFixture(null);
          }}
          onMatch={(fixtureId) => {
            // On iOS the management modal must finish dismissing before presenting the match.
            if (Platform.OS === "ios") setPendingManagedFixture(fixtureId);
            else setSelectedFixtureId(fixtureId);
            setManageOpen(false);
          }}
          onAction={confirmAction}
          onEdit={() =>
            leaveManagement(() => router.push(routes.editTournament(event.id)))
          }
          onSeed={() =>
            leaveManagement(() => router.push(routes.seedTournament(event.id)))
          }
          onCancel={confirmCancel}
          onSchedule={() =>
            leaveManagement(() => {
              setInitialAllMatches(true);
              setPoolFilter(null);
              setTeamFilter(null);
              selectTab("Schedule");
            })
          }
          onStandings={() =>
            leaveManagement(() => {
              const [firstTiedPool] = poolsWithPlayoffTies(event);
              setInitialStandingsPool(firstTiedPool);
              selectTab("Standings");
            })
          }
          onBracket={() => leaveManagement(() => selectTab("Bracket"))}
        />
      )}
      <TournamentScoreSheet
        event={event}
        fixture={selectedFixture}
        onClose={() => setSelectedFixtureId(null)}
      />
    </SafeAreaView>
  );
}
