import React, { useState } from "react";
import { Pressable, View } from "react-native";
import type {
  TeamTournament,
  TeamTournamentFixture,
} from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";
import TournamentPoolTies from "./TournamentPoolTies";
import type { SaveTie } from "./TournamentTieSheet";
import TournamentPlayoffPreview from "./TournamentPlayoffPreview";
import Button from "@/components/ui/Button";
import { fixtureGames, poolGameProgressLabel, poolRankLabel, showAdvancementCutoff } from "@beach-kings/shared";
import {
  FixtureRow,
  SectionHeading,
  TeamNames,
  poolName,
} from "./TournamentViewParts";

export function personalRole(
  fixture: TeamTournamentFixture,
  teamId: number | null,
) {
  return teamId == null
    ? null
    : [fixture.team1_id, fixture.team2_id].includes(teamId)
      ? "Play"
      : fixture.referee_team_id === teamId
        ? "Ref"
        : null;
}
export function chronological(fixtures: readonly TeamTournamentFixture[]) {
  return [...fixtures].sort(
    (a, b) =>
      Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at) ||
      a.wave_number - b.wave_number ||
      a.id - b.id,
  );
}
export function TournamentSchedule({
  event,
  pool,
  teamFilter,
  initialScope,
  onPool,
  onTeamFilter,
  onOpen,
}: {
  event: TeamTournament;
  pool: number | null;
  teamFilter: number | null;
  initialScope?: "mine" | "all";
  onPool: (pool: number | null) => void;
  onTeamFilter: (team: number | null) => void;
  onOpen: (id: number) => void;
}) {
  const [scope, setScope] = useState<"mine" | "all">(
    initialScope ??
      (event.viewer_team_id != null && pool == null && teamFilter == null
        ? "mine"
        : "all"),
  );
  const [showEarlier, setShowEarlier] = useState(false);
  const personal =
    scope === "mine" &&
    event.viewer_team_id != null &&
    pool == null &&
    teamFilter == null;
  const all = chronological(event.fixtures).filter(
    (f) =>
      (pool == null || f.pool_number === pool) &&
      (teamFilter == null || [f.team1_id, f.team2_id].includes(teamFilter)) &&
      (!personal || personalRole(f, event.viewer_team_id) != null),
  );
  const active = !["COMPLETE", "CANCELLED"].includes(event.state);
  const upcoming = all.filter((f) => f.status === "SCHEDULED");
  const earlier = all.filter((f) => f.status !== "SCHEDULED");
  const visible = active && upcoming.length ? upcoming : all;
  const pools = [...new Set(event.teams.map((t) => t.pool_number))].sort();
  const filterTeam = event.teams.find((t) => t.id === teamFilter);
  const rows = (fixtures: typeof all) =>
    fixtures.map((f) => (
      <FixtureRow
        key={f.id}
        event={event} fixture={f}
        isMine={personalRole(f, event.viewer_team_id) === "Play"}
        isRef={personalRole(f, event.viewer_team_id) === "Ref"}
        onPress={() => onOpen(f.id)}
      />
    ));
  return (
    <>
      <SectionHeading>
        {filterTeam
          ? "Team matches"
          : event.state === "COMPLETE"
            ? "Match results"
            : "Schedule"}
      </SectionHeading>
      {filterTeam && (
        <View className="mx-4 mb-3">
          <TeamNames team={filterTeam} />
          <Button
            title="Clear team filter"
            variant="ghost"
            onPress={() => onTeamFilter(null)}
          />
        </View>
      )}
      <View className="flex-row flex-wrap gap-2 px-4 pb-3">
        {event.viewer_team_id != null && (
          <Button
            title="My schedule"
            testID="tournament-my-schedule"
            variant={personal ? "secondary" : "outline"}
            onPress={() => {
              setScope("mine");
              onPool(null);
              onTeamFilter(null);
            }}
          />
        )}
        <Button
          title="All matches"
          testID="tournament-all-matches"
          variant={
            !personal && pool == null && teamFilter == null
              ? "secondary"
              : "outline"
          }
          onPress={() => {
            setScope("all");
            onPool(null);
            onTeamFilter(null);
          }}
        />
        {pools.map((p) => (
          <Button
            key={p}
            title={poolName(p)}
            variant={pool === p ? "secondary" : "outline"}
            onPress={() => {
              setScope("all");
              onPool(p);
              onTeamFilter(null);
            }}
          />
        ))}
      </View>
      {visible.length === 0 && (
        <AppText className="mx-4 my-4 text-muted">
          No matches in this view yet.
        </AppText>
      )}
      {(["POOL", "SEMIFINAL", "FINAL"] as const).map((phase) => {
        const group = visible.filter((f) => f.phase === phase);
        return group.length > 0 ? (
          <View key={phase}>
            <SectionHeading>
              {phase === "POOL"
                ? "Pool play"
                : phase === "SEMIFINAL"
                  ? "Semifinals"
                  : "Final"}
            </SectionHeading>
            {rows(group)}
          </View>
        ) : null;
      })}
      {active && upcoming.length > 0 && earlier.length > 0 && (
        <View className="mt-3">
          <Button
            title={`${showEarlier ? "Hide" : "Show"} earlier results (${earlier.length})`}
            variant="ghost"
            onPress={() => setShowEarlier((v) => !v)}
          />
          {showEarlier && rows(earlier)}
        </View>
      )}
    </>
  );
}
export function TournamentStandings({
  event,
  initialPool,
  onPool,
  onTeam,
  onResolve,
}: {
  event: TeamTournament;
  initialPool?: number;
  onPool: (pool: number) => void;
  onTeam: (team: number) => void;
  onResolve: SaveTie;
}) {
  const mine = event.teams.find((t) => t.id === event.viewer_team_id);
  const pools = [...new Set(event.teams.map((t) => t.pool_number))].sort((a, b) => a - b);
  const [selectedPool, setSelectedPool] = useState<number | null>(initialPool ?? null);
  const activePool = selectedPool != null && pools.includes(selectedPool)
    ? selectedPool
    : mine?.pool_number ?? pools[0];
  return (
    <>
      {pools.length > 1 && (
        <View className="mx-4 mt-4 flex-row gap-2">
          {pools.map((pool) => (
            <Pressable
              key={pool}
              testID={`tournament-standings-pool-${pool}`}
              accessibilityRole="tab"
              accessibilityLabel={`${poolName(pool)}${mine?.pool_number === pool ? ", your pool" : ""}`}
              accessibilityState={{ selected: activePool === pool }}
              onPress={() => setSelectedPool(pool)}
              className={`min-h-[48px] flex-1 items-center justify-center rounded-lg border px-3 py-2 ${activePool === pool ? "border-brand-teal bg-info-tint" : "border-divider bg-surface"}`}
            >
              <AppText className="text-[14px] font-semibold text-default">{poolName(pool)}</AppText>
              {mine?.pool_number === pool && <AppText className="mt-0.5 text-[11px] text-muted">Your pool</AppText>}
            </Pressable>
          ))}
        </View>
      )}

      {event.state === "POOL_REVIEW" && (
        <AppText className="mx-4 mt-4 text-[13px] text-muted">
          Pool results are in · Awaiting organizer review
        </AppText>
      )}
      {pools.filter((pool) => pool === activePool).map((pool) => {
        const rows = event.standings[String(pool)] ?? [];
        const games = event.fixtures
          .filter((fixture) => fixture.phase === "POOL" && fixture.pool_number === pool)
          .flatMap(fixtureGames);
        const cutoff = showAdvancementCutoff(event, pool);
        return (
          <View key={pool}>
            <SectionHeading>
              {poolName(pool)} ·{" "}
              {event.pool_complete[String(pool)]
                ? "Complete"
                : poolGameProgressLabel(games)}
              {mine?.pool_number === pool ? " · Your pool" : ""}
            </SectionHeading>
            <AppText className="mx-4 mb-3 text-[13px] text-muted">
              Top 2 advance to {pools.length > 1 ? "semifinals" : "the final"}
            </AppText>
            <View className="flex-row gap-2 bg-surface px-4 py-2">
              <AppText className="flex-1 text-[12px] text-muted">Team</AppText>
              <AppText className="w-10 text-right text-[12px] font-semibold text-muted">
                W–L
              </AppText>
              <AppText
                accessibilityLabel="Point difference"
                className="w-10 text-right text-[12px] text-muted"
              >
                Pts ±
              </AppText>
            </View>
            {rows.map((row, index) => {
              const team = event.teams.find((t) => t.id === row.team_id);
              if (!team) return null;
              const place = poolRankLabel(event, pool, team.id);
              const spokenPlace = place.startsWith('T') ? `Tied for place ${place.slice(1)}` : `Place ${place}`;
              return (
                <View key={row.team_id}>
                  {index === 2 && cutoff && (
                    <View className="border-t-2 border-brand-teal px-4 py-1">
                      <AppText className="text-[11px] text-muted">
                        Advancement cutoff
                      </AppText>
                    </View>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${spokenPlace}, ${team.players.map((p) => p.name).join(" / ")}, ${row.wins} ${row.wins === 1 ? 'win' : 'wins'}, ${row.losses} ${row.losses === 1 ? 'loss' : 'losses'}. View matches`}
                    onPress={() => onTeam(team.id)}
                    className={`min-h-[74px] flex-row items-center gap-2 border-b border-divider px-4 py-3 ${team.id === event.viewer_team_id ? "bg-info-tint" : "bg-surface"}`}
                  >
                    <AppText className="w-7 text-[13px] font-bold text-muted">
                      {place}
                    </AppText>
                    <View className="flex-1">
                      <TeamNames team={team} />
                      {team.id === event.viewer_team_id && (
                        <AppText className="mt-1 text-[11px] font-bold text-brand-teal">
                          You
                        </AppText>
                      )}
                    </View>
                    <AppText className="w-10 text-right text-[13px] font-bold text-default">
                      {row.wins}–{row.losses}
                    </AppText>
                    <AppText className="w-10 text-right text-[12px] text-muted">
                      {row.point_difference > 0 ? "+" : ""}
                      {row.point_difference}
                    </AppText>
                  </Pressable>
                </View>
              );
            })}
            <TournamentPoolTies event={event} pool={pool} onResolve={onResolve} />
            <Button
              title={`View ${poolName(pool)} matches →`}
              variant="ghost"
              onPress={() => onPool(pool)}
            />
          </View>
        );
      })}
    </>
  );
}
export function TournamentBracket({
  event, onOpen, busy, onStart, onStandings,
}: {
  event: TeamTournament;
  onOpen: (id: number) => void;
  busy: boolean;
  onStart: (matchups: number[][]) => void;
  onStandings: () => void;
}) {
  if (event.state === "POOL_REVIEW") {
    return <TournamentPlayoffPreview event={event} busy={busy} onStart={onStart} onStandings={onStandings} />;
  }
  const semis = event.fixtures.filter((f) => f.phase === "SEMIFINAL");
  const final = event.fixtures.find((f) => f.phase === "FINAL");
  const champion = event.teams.find((t) => t.placement === 1);
  const multiPool = new Set(event.teams.map((t) => t.pool_number)).size > 1;
  const card = (f: TeamTournamentFixture) => (
    <View
      key={f.id}
      className={`mx-4 mb-3 overflow-hidden rounded-xl border ${personalRole(f, event.viewer_team_id) === "Play" ? "border-brand-teal" : "border-divider"}`}
    >
      <FixtureRow
        event={event} fixture={f}
        isMine={personalRole(f, event.viewer_team_id) === "Play"}
        isRef={personalRole(f, event.viewer_team_id) === "Ref"}
        onPress={() => onOpen(f.id)}
      />

    </View>
  );
  return (
    <>
      {champion && (
        <View className="mx-4 mt-4 rounded-xl bg-warning-tint p-4">
          <AppText className="mb-2 text-[12px] font-bold text-warning">
            CHAMPIONS
          </AppText>
          <TeamNames team={champion} />
        </View>
      )}
      {semis.length === 0 && !final && (
        <AppText className="mx-4 mt-4 text-[14px] text-muted">
          {event.state === "CANCELLED"
            ? "Tournament cancelled"
            : "Waiting for pool play"}
        </AppText>
      )}
      {multiPool && (
        <>
          <SectionHeading>Semifinals</SectionHeading>
          {semis.length ? (
            semis.map(card)
          ) : (
            <View className="mx-4 rounded-xl bg-surface p-4">
              <AppText className="text-muted">Pool A #1 vs Pool B #2</AppText>
              <AppText className="mt-2 text-muted">
                Pool B #1 vs Pool A #2
              </AppText>
            </View>
          )}
        </>
      )}
      {multiPool && (
        <AppText className="mt-2 text-center text-[20px] text-brand-teal">
          ↓
        </AppText>
      )}
      <SectionHeading>Final</SectionHeading>
      {final ? (
        card(final)
      ) : (
        <View className="mx-4 rounded-xl bg-surface p-4">
          {(semis.length ? chronological(semis).map((semi, index) =>
            (semi.winner_team_id === semi.team1_id && semi.team1_label) ||
            (semi.winner_team_id === semi.team2_id && semi.team2_label) ||
            `Winner of semifinal ${index + 1}`
          ) : multiPool ? ["Winner of semifinal 1", "Winner of semifinal 2"] : ["Pool #1", "Pool #2"]).map((label, i) =>
            <AppText key={i} className="py-1 text-[14px] text-default">{label}</AppText>
          )}
        </View>
      )}
    </>
  );
}
export function TournamentTeams({
  event,
  onTeam,
  onSeed,
}: {
  event: TeamTournament;
  onTeam: (team: number) => void;
  onSeed: () => void;
}) {
  const pools = [...new Set(event.teams.map((t) => t.pool_number))].sort();
  return (
    <>
      <SectionHeading>{event.teams.length} teams</SectionHeading>
      {event.viewer_is_director && event.state === "READY" && (
        <View className="mx-4 mb-3">
          <Button
            title="Seed teams"
            testID="tournament-seed-teams"
            variant="outline"
            onPress={onSeed}
          />
        </View>
      )}
      {pools.map((pool) => (
        <View key={pool}>
          <SectionHeading>{poolName(pool)}</SectionHeading>
          {event.teams
            .filter((t) => t.pool_number === pool)
            .sort(
              (a, b) =>
                Number(b.id === event.viewer_team_id) -
                  Number(a.id === event.viewer_team_id) || a.seed - b.seed,
            )
            .map((team) => (
              <View
                key={team.id}
                className={`border-b border-divider px-4 py-2 ${team.id === event.viewer_team_id ? "bg-info-tint" : "bg-surface"}`}
              >
                {team.id === event.viewer_team_id && (
                  <AppText className="mb-2 text-[12px] font-bold text-brand-teal">
                    Your team
                  </AppText>
                )}
                <TeamNames team={team} interactive />
                <View className="mt-2 flex-row items-center justify-between">
                  <AppText className="text-[12px] text-muted">
                    {team.placement != null
                      ? `Place ${team.placement}`
                      : `Seed ${team.seed}`}
                  </AppText>
                  <Button
                    title="View team matches"
                    variant="ghost"
                    onPress={() => onTeam(team.id)}
                  />
                </View>
              </View>
            ))}
        </View>
      ))}
    </>
  );
}
