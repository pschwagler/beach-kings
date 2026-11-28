import React from "react";
import { View } from "react-native";
import type { TeamTournament } from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import { fixtureGames } from "@/features/tournaments/fixtureGames";
import { playerWaitingState } from "@/features/tournaments/presentation";
import TournamentArrivalNotes from "./TournamentArrivalNotes";
import { TournamentArrival } from "./TournamentDetailsSheet";
import { chronological, personalRole } from "./TournamentCompetitionViews";
import {
  FixtureRow,
  SectionHeading,
  TeamNames,
  poolName,
} from "./TournamentViewParts";

export default function TournamentOverview({
  event,
  onOpen,
  onSchedule,
  onStandings,
  onBracket,
  organizer,
}: {
  event: TeamTournament;
  onOpen: (id: number) => void;
  onSchedule: () => void;
  onStandings: () => void;
  onBracket: () => void;
  organizer?: React.ReactNode;
}) {
  const team = event.teams.find((t) => t.id === event.viewer_team_id);
  const ended = ["COMPLETE", "CANCELLED"].includes(event.state);
  const duties =
    !ended && team
      ? chronological(
          event.fixtures.filter(
            (f) => f.status === "SCHEDULED" && personalRole(f, team.id) != null,
          ),
        )
      : [];
  const waiting = team ? playerWaitingState(event, team.id) : null;
  const played = team
    ? event.fixtures
        .filter((fixture) => [fixture.team1_id, fixture.team2_id].includes(team.id))
        .flatMap(fixtureGames)
        .filter((game) => game.status !== "SCHEDULED")
    : [];
  const wins = played.filter((f) => f.winner_team_id === team?.id).length;
  return (
    <>
      {organizer}
      {event.state === "READY" && (
        <>
          <TournamentArrival event={event} />
          <TournamentArrivalNotes event={event} />
        </>
      )}
      {team && (
        <View className="mx-4 mt-4 rounded-xl bg-surface p-4">
          <AppText className="mb-2 text-[12px] font-bold text-muted">
            Your team · {poolName(team.pool_number)}
          </AppText>
          <TeamNames team={team} />
          {event.state === "COMPLETE" && (
            <AppText className="mt-3 text-[28px] font-bold text-brand-teal">
              {team.placement === 1 ? "1st place" : `Place ${team.placement}`}
            </AppText>
          )}
          {played.length > 0 && (
            <AppText className="mt-2 text-[13px] text-muted">
              Tournament record · {wins}–{played.length - wins}
              {played.some((f) => f.status === "FORFEIT")
                ? " (includes forfeits)"
                : ""}
            </AppText>
          )}
        </View>
      )}
      {duties.length > 0 ? (
        <>
          <SectionHeading>Up next</SectionHeading>
          <View testID="tournament-personal-agenda">
            {duties.slice(0, 2).map((f, index) => (
              <View key={f.id}>
                {index > 0 && <SectionHeading>Then</SectionHeading>}
                <FixtureRow
                  event={event} fixture={f}
                  isMine={personalRole(f, team!.id) === "Play"}
                  isRef={personalRole(f, team!.id) === "Ref"}
                  onPress={() => onOpen(f.id)}
                />
              </View>
            ))}
          </View>
          <View className="mx-4 mt-2">
            <Button
              title="View my full schedule"
              variant="ghost"
              onPress={onSchedule}
            />
            <Button
              title="View your pool standings"
              variant="ghost"
              onPress={onStandings}
            />
          </View>
        </>
      ) : (
        <View className="mx-4 mt-4 rounded-xl bg-surface p-4">
          <AppText className="text-[16px] font-bold text-default">
            {event.state === "COMPLETE"
              ? "Final results are in"
              : event.state === "CANCELLED"
                ? "Tournament cancelled"
                : event.state === "READY"
                  ? "Schedule ready to review"
                  : (waiting?.title ?? "Follow the tournament")}
          </AppText>
          <AppText className="mt-2 text-[14px] text-muted">
            {event.state === "COMPLETE"
              ? "See all placements below."
              : event.state === "CANCELLED"
                ? "No matches will be played."
                : event.state === "READY"
                  ? "The organizer starts play when everyone is ready."
                  : (waiting?.detail ??
                    "Open Schedule for matches and courts.")}
          </AppText>
          <Button
            title={
              event.state === "COMPLETE"
                ? "View match history"
                : "View schedule"
            }
            variant="ghost"
            onPress={onSchedule}
          />
          {!ended && event.state !== "READY" && (
            <Button
              title={
                event.state === "POOL_PLAY" || event.state === "POOL_REVIEW"
                  ? "View standings"
                  : "View bracket"
              }
              variant="outline"
              onPress={
                event.state === "POOL_PLAY" || event.state === "POOL_REVIEW"
                  ? onStandings
                  : onBracket
              }
            />
          )}
        </View>
      )}
      {event.state === "COMPLETE" && (
        <>
          <SectionHeading>Final placements</SectionHeading>
          {[...event.teams]
            .sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99))
            .map((t) => (
              <View
                key={t.id}
                className={`min-h-[72px] flex-row items-center gap-3 border-b border-divider px-4 py-3 ${t.id === team?.id ? "bg-info-tint" : "bg-surface"}`}
              >
                <AppText className="w-7 text-[18px] font-bold text-brand-teal">
                  {t.placement}
                </AppText>
                <TeamNames team={t} inline />
                {t.id === team?.id && (
                  <AppText className="text-[12px] font-bold text-brand-teal">
                    You
                  </AppText>
                )}
              </View>
            ))}
        </>
      )}
    </>
  );
}
