import React from "react";
import { Pressable, View } from "react-native";
import { XIcon } from "@/components/ui/icons";
import { usePaletteColors } from "@/theme/usePaletteColors";
import AppText from "@/components/ui/AppText";
import Avatar from "@/components/ui/Avatar";
import type { SelectedTournamentPlayer } from "./TournamentPlayerPicker";

const TEAM_KEYS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
] as const;

export type TeamDraft = [
  SelectedTournamentPlayer | null,
  SelectedTournamentPlayer | null,
];
interface Props {
  readonly teams: readonly TeamDraft[];
  readonly onAdd: () => void;
  readonly onRemove: (index: number) => void;
  readonly onPick: (team: number, player: 0 | 1) => void;
}

function PersonSlot({
  player,
  label,
  onPress,
}: {
  player: SelectedTournamentPlayer | null;
  label: string;
  onPress: () => void;
}): React.ReactNode {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${player?.name ?? "Choose player"}`}
      onPress={onPress}
      className="min-h-[56px] flex-1 flex-row items-center gap-2 px-2 active:opacity-70"
    >
      {player ? (
        <Avatar
          name={player.name}
          imageUrl={player.avatar}
          colorSeed={player.id ?? player.name}
          size="sm"
        />
      ) : (
        <View className="h-8 w-8 items-center justify-center rounded-full bg-elevated">
          <AppText className="text-[18px] text-brand-teal">+</AppText>
        </View>
      )}
      <AppText
        className={`flex-1 text-[13px] ${player ? "font-semibold text-default" : "text-brand-teal"}`}
        numberOfLines={2}
      >
        {player?.name ?? label}
      </AppText>
    </Pressable>
  );
}

export default function TournamentTeamsFields({
  teams,
  onAdd,
  onRemove,
  onPick,
}: Props): React.ReactNode {
  const palette = usePaletteColors();
  return (
    <View className="mt-5">
      <View className="mb-2 min-h-[44px] flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-2">
          <AppText
            accessibilityRole="header"
            className="text-[17px] font-bold text-default"
          >
            Teams
          </AppText>
          <AppText className="text-[13px] text-muted">
            {teams.length} of 10
          </AppText>
        </View>
        {teams.length > 0 && teams.length < 10 && (
          <Pressable
            testID="tournament-add-team"
            accessibilityRole="button"
            onPress={onAdd}
            className="min-h-[44px] justify-center px-1 active:opacity-70"
          >
            <AppText className="text-[14px] font-semibold text-brand-teal">
              + Add team
            </AppText>
          </Pressable>
        )}
      </View>
      {teams.length === 0 ? (
        <Pressable
          testID="tournament-add-team"
          accessibilityRole="button"
          accessibilityLabel="Add your first team"
          onPress={onAdd}
          className="min-h-[76px] justify-center rounded-xl border border-divider bg-surface px-4 py-3 active:opacity-70"
        >
          <AppText className="text-[15px] font-semibold text-brand-teal">
            + Add your first team
          </AppText>
          <AppText className="mt-1 text-[13px] text-muted">
            Choose two players or enter guests by name
          </AppText>
        </Pressable>
      ) : (
        teams.map((team, index) => (
          <View key={TEAM_KEYS[index]} className="mb-2">
            <View className="flex-row items-center rounded-xl border border-divider bg-surface px-2 py-1">
              <PersonSlot
                player={team[0]}
                label={team[0] ? "Player 1" : "Choose player"}
                onPress={() => onPick(index, 0)}
              />
              <View className="h-8 w-px bg-divider" />
              <PersonSlot
                player={team[1]}
                label={team[1] ? "Player 2" : "Choose partner"}
                onPress={() => onPick(index, 1)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove team ${index + 1}`}
                onPress={() => onRemove(index)}
                className="h-11 w-11 shrink-0 items-center justify-center active:opacity-70"
              >
                <XIcon size={18} color={palette.textMuted} />
              </Pressable>
            </View>
            {team.some((player) => player == null) && (
              <AppText className="ml-2 mt-1 text-[12px] text-muted">
                Choose {team[0] ? "a partner" : "a player"} to complete this
                team
              </AppText>
            )}
          </View>
        ))
      )}
    </View>
  );
}
