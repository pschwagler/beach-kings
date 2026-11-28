import React from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { fixtureFormatLabel, secondGameUpNext } from "@beach-kings/shared";
import type {
  TeamTournament,
  TeamTournamentTeam,
  TeamTournamentFixture,
} from "@beach-kings/shared";
import { fixtureGames, gameResultDescription } from "@/features/tournaments/fixtureGames";
import AppText from "@/components/ui/AppText";
import TournamentGameGrid from "./TournamentGameGrid";
import { ChevronRightIcon } from "@/components/ui/icons";
import { usePaletteColors } from "@/theme/usePaletteColors";
import Avatar from "@/components/ui/Avatar";
import { routes } from "@/lib/navigation";

export const eventTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
export const eventDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
export const poolName = (pool: number) =>
  `Pool ${String.fromCharCode(64 + pool)}`;
export function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <AppText
      accessibilityRole="header"
      className="px-4 pt-5 pb-2 text-[16px] font-bold text-default"
    >
      {children}
    </AppText>
  );
}
export function TeamNames({
  team,
  interactive = false,
  inline = false,
}: {
  team: TeamTournamentTeam;
  interactive?: boolean;
  inline?: boolean;
}) {
  const router = useRouter();
  if (interactive)
    return (
      <View className="flex-row gap-3">
        {team.players.map((player) => (
          <Pressable
            key={player.id ?? player.name}
            accessibilityRole="link"
            accessibilityLabel={`View ${player.name}'s profile`}
            disabled={player.id == null}
            onPress={() => router.push(routes.player(player.id!))}
            className="min-h-[48px] flex-1 flex-row items-center gap-2"
          >
            <Avatar
              name={player.name}
              imageUrl={player.avatar}
              colorSeed={player.id ?? player.name}
              size="sm"
            />
            <AppText className="flex-1 text-[13px] font-semibold text-brand-teal">
              {player.name}
            </AppText>
          </Pressable>
        ))}
      </View>
    );
  return (
    <View className={`${inline ? "flex-1" : "w-full"} flex-row items-center gap-2`}>
      <View className="flex-row items-center">
        {team.players.map((player, index) => (
          <View key={player.id ?? player.name} className={index ? "-ml-2" : ""}>
            <Avatar
              name={player.name}
              imageUrl={player.avatar}
              colorSeed={player.id ?? player.name}
              size="sm"
            />
          </View>
        ))}
      </View>
      <View className="flex-1">
        {team.players.map((player) => (
          <AppText
            key={player.id ?? player.name}
            className="text-[14px] font-semibold text-default"
          >
            {player.name}
          </AppText>
        ))}
      </View>
    </View>
  );
}
export function FixtureRow({
  fixture,
  event,
  isMine = false,
  isRef = false,
  onPress,
}: {
  fixture: TeamTournamentFixture;
  event: TeamTournament;
  isMine?: boolean;
  isRef?: boolean;
  onPress: () => void;
}) {
  const phase =
    fixture.phase === "POOL"
      ? poolName(fixture.pool_number ?? 1)
      : fixture.phase === "SEMIFINAL"
        ? "Semifinal"
        : "Final";
  const palette = usePaletteColors();
  const games = fixtureGames(fixture);
  const hasResults = games.some((game) => game.status !== "SCHEDULED" || game.live_score);
  const format = fixtureFormatLabel(event, fixture);
  const scheduled = eventTime(fixture.scheduled_at);
  const role = isMine ? "Play" : isRef ? "Ref" : "";
  const team1 = fixture.team1_label ?? "TBD";
  const team2 = fixture.team2_label ?? "TBD";
  const descriptions = hasResults ? games.map((game, index) => {
    if (index === 1 && secondGameUpNext(fixture)) return "Game 2 up next";
    return `${games.length > 1 ? `Game ${index + 1}. ` : ""}${gameResultDescription(fixture, game)}`;
  }) : [];
  return (
    <Pressable
      testID={`tournament-fixture-${fixture.id}`}
      accessibilityRole="button"
      accessibilityLabel={[role, phase, format, scheduled, fixture.court_name, `${team1} versus ${team2}`, ...descriptions].filter(Boolean).join(", ")}
      onPress={onPress}
      className={`min-h-[88px] border-b border-divider px-4 py-3 active:opacity-70 ${isMine || isRef ? "bg-info-tint" : "bg-surface"}`}
    >
      <View className="flex-row items-center gap-2">
        <AppText className="text-[15px] font-bold text-default">{scheduled}</AppText>
        <AppText className="flex-1 text-[13px] text-muted">{fixture.court_name}</AppText>
        {role !== "" && <AppText className="text-[12px] font-bold text-brand-teal">{role}</AppText>}
        <ChevronRightIcon size={16} color={palette.textTertiary} />
      </View>
      <AppText className="mt-1 text-[13px] text-muted">{phase} · {format}</AppText>
      {hasResults ? <TournamentGameGrid fixture={fixture} /> : (
        <View className="mt-2 gap-1">
          <AppText className="text-[14px] font-semibold text-default">{team1}</AppText>
          <AppText className="text-[14px] text-default">vs {team2}</AppText>
        </View>
      )}
    </Pressable>
  );
}
