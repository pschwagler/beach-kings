/** Optional competition choices belong in one settings area. */
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import type { TournamentStageFormats } from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";
import AppSwitch from "@/components/ui/AppSwitch";
import { poolFormat, poolSizes } from "@/features/tournaments/formats";
import TournamentFormatFields from "./TournamentFormatFields";

interface Props {
  readonly formats: TournamentStageFormats;
  readonly onChangeFormats: (value: TournamentStageFormats) => void;
  readonly teamCount: number;
  readonly teamReffing: boolean;
  readonly onChangeTeamReffing: (value: boolean) => void;
}

export default function TournamentSettings({
  formats,
  onChangeFormats,
  teamCount,
  teamReffing,
  onChangeTeamReffing,
}: Props): React.ReactNode {
  const [expanded, setExpanded] = useState(false);
  const unsupported =
    poolSizes(teamCount).some(
      (size) => poolFormat(formats, size).kind === "best_of_three",
    ) || formats.playoff.kind !== "single_set";
  return (
    <View className="mt-5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Tournament settings"
        accessibilityValue={{
          text: unsupported
            ? "Update the saved scoring format before starting"
            : "Scoring and referee assignments",
        }}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((open) => !open)}
        className="min-h-[60px] flex-row items-center gap-3 rounded-xl border border-divider bg-surface px-4 py-3 active:opacity-70"
      >
        <View className="flex-1">
          <AppText className="text-[15px] font-semibold text-default">
            Settings
          </AppText>
          <AppText className="mt-1 text-[13px] text-muted">
            {unsupported
              ? "Update the saved scoring format before starting"
              : "Scoring and referee assignments"}
          </AppText>
        </View>
        <AppText className="text-[20px] text-brand-teal">
          {expanded ? "−" : "+"}
        </AppText>
      </Pressable>
      {expanded && (
        <View className="mt-3">
          <TournamentFormatFields
            value={formats}
            onChange={onChangeFormats}
            teamCount={teamCount}
          />
          <View className="mt-3 flex-row items-center gap-3 rounded-xl border border-divider bg-surface px-4 py-3">
            <View className="flex-1">
              <AppText className="text-[15px] font-semibold text-default">
                Teams referee matches
              </AppText>
              <AppText className="mt-1 text-[12px] leading-5 text-muted">
                {teamReffing
                  ? "Assign a nonplaying team to each match"
                  : "Organizer provides referees"}
              </AppText>
            </View>
            <AppSwitch
              testID="tournament-team-refereeing"
              accessibilityLabel="Teams referee matches"
              value={teamReffing}
              onValueChange={onChangeTeamReffing}
            />
          </View>
          <AppText className="mt-3 text-[12px] leading-5 text-muted">
            These settings lock when play starts.
          </AppText>
        </View>
      )}
    </View>
  );
}
