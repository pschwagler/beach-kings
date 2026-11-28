import React from "react";
import { View } from "react-native";
import { poolsWithPlayoffTies, type TeamTournament } from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import { SectionHeading, TeamNames, poolName } from "./TournamentViewParts";

export default function TournamentPlayoffPreview({
  event,
  busy,
  onStart,
  onStandings,
}: {
  event: TeamTournament;
  busy: boolean;
  onStart: (matchups: number[][]) => void;
  onStandings: () => void;
}) {
  const multiPool = event.teams.some((team) => team.pool_number === 2);
  const slots = multiPool
    ? [
        [
          [1, 1],
          [2, 2],
        ],
        [
          [2, 1],
          [1, 2],
        ],
      ]
    : [
        [
          [1, 1],
          [1, 2],
        ],
      ];
  const pairings = slots.map((pair) =>
    pair.map(([pool, place]) => ({
      label: `${poolName(pool)} #${place}`,
      team: event.teams.find(
        (team) =>
          team.id === event.standings[String(pool)]?.[place - 1]?.team_id,
      ),
    })),
  );
  const tied = poolsWithPlayoffTies(event).length > 0;
  const ready =
    !tied && pairings.every((pair) => pair.every((slot) => slot.team));
  return (
    <>
      <SectionHeading>Playoff bracket preview</SectionHeading>
      {ready ? (
        <>
          {pairings.map((pair, i) => (
            <View
              key={i}
              className="mx-4 mb-3 gap-3 rounded-xl border border-divider bg-surface p-4"
            >
              <AppText className="font-bold text-brand-teal">
                {multiPool ? `Semifinal ${i + 1}` : "Championship"}
              </AppText>
              {pair.map(({ label, team }) => (
                <View key={label} className="gap-1">
                  <AppText className="text-[12px] text-muted">{label}</AppText>
                  <TeamNames team={team!} />
                </View>
              ))}
            </View>
          ))}
          {multiPool && (
            <View className="mx-4 mb-3 rounded-xl border border-divider bg-surface p-4">
              <AppText className="font-bold text-brand-teal">
                Championship
              </AppText>
              <AppText className="mt-2 text-default">
                Winner of semifinal 1 vs. winner of semifinal 2
              </AppText>
            </View>
          )}
        </>
      ) : (
        <AppText className="mx-4 mb-3 text-default">
          {tied
            ? "Pool ties need to be resolved before the bracket is set."
            : "Waiting for the final pool standings."}
        </AppText>
      )}
      <View className="mx-4 gap-2">
        {ready && event.viewer_is_director && (
          <>
            <AppText className="text-[13px] text-muted">
              Starting playoffs locks pool scores and puts these matches on the
              schedule.
            </AppText>
            <Button
              title="Start playoffs"
              variant="primary"
              loading={busy}
              disabled={busy}
              onPress={() =>
                onStart(
                  pairings.map((pair) => pair.map((slot) => slot.team!.id)),
                )
              }
            />
          </>
        )}
        <Button
          title="View pool standings"
          variant="outline"
          onPress={onStandings}
          disabled={busy}
        />
      </View>
    </>
  );
}
