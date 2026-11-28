/** Tap a rule summary to customize; routine setup stays compact. */
import React, { useEffect, useState } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";
import type {
  TournamentStageFormat,
  TournamentStageFormats,
} from "@beach-kings/shared";
import { tournamentFormatLabel } from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";
import AppSwitch from "@/components/ui/AppSwitch";
import {
  formatSummary,
  poolFormat,
  poolSizes,
  poolScoringLabel,
} from "@/features/tournaments/formats";
import { usePaletteColors } from "@/theme/usePaletteColors";
export { DEFAULT_TOURNAMENT_FORMATS } from "@/features/tournaments/formats";

const FORMATS = ["single_set", "two_sets"] as const;

function FormatField({
  title,
  pool,
  value,
  onChange,
}: {
  title: string;
  pool: boolean;
  value: TournamentStageFormat;
  onChange: (format: TournamentStageFormat) => void;
}): React.ReactNode {
  const palette = usePaletteColors();
  const target = value.targets[0];
  const highestTarget = Math.max(...value.targets);
  const mixedTargets = value.kind === "two_sets" && value.targets[1] !== target;
  const [capDraft, setCapDraft] = useState(String(value.cap ?? ""));
  useEffect(() => setCapDraft(String(value.cap ?? "")), [value.cap]);
  const change = (kind: TournamentStageFormat["kind"], points: number) =>
    onChange({
      ...value,
      kind,
      targets:
        kind === "single_set"
          ? [points]
          : kind === "two_sets"
            ? [points, points]
            : [points, points, Math.min(15, points)],
      cap: value.cap == null ? null : Math.max(value.cap, points),
    });
  return (
    <View className="pb-4">
      {pool || value.kind !== "single_set" ? (
        <>
          <AppText className="mb-2 text-[13px] font-semibold text-default">
            Games per matchup
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            {FORMATS.filter((kind) => pool || kind === "single_set").map(
              (kind) => {
                const label = tournamentFormatLabel({
                  kind,
                  targets:
                    kind === value.kind ? value.targets : [target, target],
                });
                return (
                  <Pressable
                    key={kind}
                    accessibilityRole="radio"
                    accessibilityLabel={`${title}: ${label}`}
                    accessibilityState={{ checked: value.kind === kind }}
                    onPress={() => {
                      if (value.kind !== kind) change(kind, target);
                    }}
                    className={`min-h-[52px] justify-center rounded-lg border px-3 ${value.kind === kind ? "border-brand-teal bg-info-tint" : "border-divider bg-page"}`}
                  >
                    <AppText className="text-[13px] font-semibold text-default">
                      {label}
                    </AppText>
                  </Pressable>
                );
              },
            )}
          </View>
        </>
      ) : (
        <AppText className="text-[14px] text-default">
          {tournamentFormatLabel(value)} per playoff matchup.
        </AppText>
      )}
      <AppText className="mb-2 mt-4 text-[13px] font-semibold text-default">
        {value.kind === "single_set" ? "Points to win" : "Points per game"}
      </AppText>
      {mixedTargets && (
        <AppText className="mb-2 text-[13px] text-muted">
          Game 1 to {target} · Game 2 to {value.targets[1]}. Select a target to
          apply it to both games.
        </AppText>
      )}
      <View className="flex-row flex-wrap gap-2">
        {[7, 11, 15, 21, 28].map((points) => (
          <Pressable
            key={points}
            accessibilityRole="radio"
            accessibilityLabel={`${title}: ${points} points`}
            accessibilityState={{ checked: !mixedTargets && target === points }}
            onPress={() => change(value.kind, points)}
            className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2 ${!mixedTargets && target === points ? "border-brand-teal bg-info-tint" : "border-divider bg-page"}`}
          >
            <AppText className="font-semibold text-default">{points}</AppText>
          </Pressable>
        ))}
      </View>
      <AppText className="mt-2 text-[12px] leading-5 text-muted">
        Win by 2
        {value.kind === "best_of_three"
          ? ` · deciding set to ${value.targets[2]}`
          : ""}
        {value.kind === "two_sets"
          ? " · each game counts separately in pool standings"
          : ""}
      </AppText>
      <View className="mt-3 flex-row items-center justify-between gap-3">
        <View className="flex-1">
          <AppText className="text-[14px] font-semibold text-default">
            Score cap
          </AppText>
          <AppText className="mt-1 text-[12px] text-muted">
            {value.cap == null
              ? "Play until a team wins by 2"
              : "The game ends at the cap, even by 1"}
          </AppText>
        </View>
        <AppSwitch
          accessibilityLabel={`${title}: Score cap`}
          value={value.cap != null}
          onValueChange={(enabled) =>
            onChange({
              ...value,
              cap: enabled ? Math.min(99, highestTarget + 2) : null,
            })
          }
        />
      </View>
      {value.cap != null && (
        <View className="mt-2 flex-row items-center justify-between">
          <AppText className="text-[13px] text-default">Cap at</AppText>
          <TextInput
            accessibilityLabel={`${title}: Cap points`}
            value={capDraft}
            keyboardType="number-pad"
            inputAccessoryViewID={
              Platform.OS === "ios" ? "tournament-setup-keyboard" : undefined
            }
            maxLength={2}
            onChangeText={(text) => {
              setCapDraft(text);
              const cap = Number(text);
              if (Number.isInteger(cap) && cap >= highestTarget && cap <= 99)
                onChange({ ...value, cap });
            }}
            onEndEditing={() => {
              const cap = Number(capDraft);
              if (Number.isInteger(cap) && cap >= highestTarget && cap <= 99)
                onChange({ ...value, cap });
              else setCapDraft(String(value.cap));
            }}
            selectTextOnFocus
            className="min-h-[44px] min-w-[64px] rounded-lg border border-divider px-3 text-center text-[15px] text-default"
            placeholderTextColor={palette.textTertiary}
          />
        </View>
      )}
    </View>
  );
}

export default function TournamentFormatFields({
  value,
  onChange,
  teamCount = 0,
}: {
  value: TournamentStageFormats;
  onChange: (formats: TournamentStageFormats) => void;
  teamCount?: number;
}): React.ReactNode {
  const [open, setOpen] = useState<"pool" | "playoff" | null>(null);
  const [size, setSize] = useState(4);
  const sizes = poolSizes(teamCount);
  const selectedSize = sizes.includes(size) ? size : sizes[0];
  const unsupported =
    sizes.some((count) => poolFormat(value, count).kind === "best_of_three") ||
    value.playoff.kind !== "single_set";
  return (
    <>
      <View className="overflow-hidden rounded-xl border border-divider bg-surface">
        {(["pool", "playoff"] as const).map((stage) => (
          <View
            key={stage}
            className={stage === "playoff" ? "border-t border-divider" : ""}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${stage === "pool" ? "pool scoring" : "playoff scoring"}`}
              accessibilityValue={{
                text:
                  stage === "pool"
                    ? sizes
                        .map(
                          (count) =>
                            `${poolScoringLabel(teamCount, count)}: ${formatSummary(poolFormat(value, count))}${poolFormat(value, count).kind === "best_of_three" ? ". Choose a supported format" : ""}`,
                        )
                        .join(". ")
                    : `${formatSummary(value.playoff)}${value.playoff.kind !== "single_set" ? ". Choose a supported format" : ""}`,
              }}
              accessibilityState={{ expanded: open === stage }}
              onPress={() => {
                setOpen(open === stage ? null : stage);
                if (stage === "pool") setSize(sizes[0]);
              }}
              className="min-h-[64px] flex-row items-center gap-3 px-4 py-3 active:opacity-70"
            >
              <View className="flex-1">
                <AppText className="text-[15px] font-semibold text-default">
                  {stage === "pool" ? "Pool scoring" : "Playoff scoring"}
                  {(
                    stage === "pool"
                      ? sizes.some(
                          (count) =>
                            poolFormat(value, count).kind === "best_of_three",
                        )
                      : value.playoff.kind !== "single_set"
                  )
                    ? " · update required"
                    : ""}
                </AppText>
                {stage === "pool" ? (
                  sizes.map((count) => (
                    <AppText
                      key={count}
                      className="mt-1 text-[12px] leading-5 text-muted"
                    >
                      {poolScoringLabel(teamCount, count)} ·{" "}
                      {formatSummary(poolFormat(value, count))}
                    </AppText>
                  ))
                ) : (
                  <AppText className="mt-1 text-[12px] leading-5 text-muted">
                    {formatSummary(value.playoff)}
                  </AppText>
                )}
              </View>
              <AppText className="text-[18px] text-brand-teal">
                {open === stage ? "−" : "›"}
              </AppText>
            </Pressable>
            {open === stage && (
              <View className="px-4">
                {stage === "pool" && (
                  <>
                    <AppText className="mb-2 text-[12px] leading-5 text-muted">
                      Pool sizes come from the team list. Edit the match scoring
                      below.
                    </AppText>
                    {sizes.length === 1 ? (
                      <AppText className="mb-4 text-[14px] font-semibold text-default">
                        {poolScoringLabel(teamCount, selectedSize)}
                      </AppText>
                    ) : (
                      <View className="mb-4 flex-row gap-2">
                        {sizes.map((count) => (
                          <Pressable
                            key={count}
                            accessibilityRole="radio"
                            accessibilityLabel={`Rules for ${count}-team pools`}
                            accessibilityState={{
                              checked: selectedSize === count,
                            }}
                            onPress={() => setSize(count)}
                            className={`min-h-[44px] flex-1 items-center justify-center rounded-lg border ${selectedSize === count ? "border-brand-teal bg-info-tint" : "border-divider bg-page"}`}
                          >
                            <AppText className="text-[13px] font-semibold text-default">
                              {poolScoringLabel(teamCount, count)}
                            </AppText>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </>
                )}
                <FormatField
                  key={stage === "pool" ? `pool-${selectedSize}` : stage}
                  pool={stage === "pool"}
                  title={stage === "pool" ? "Pool scoring" : "Playoff scoring"}
                  value={
                    stage === "pool"
                      ? poolFormat(value, selectedSize)
                      : value.playoff
                  }
                  onChange={(rule) =>
                    onChange(
                      stage === "pool"
                        ? {
                            ...value,
                            pool_by_size: {
                              ...value.pool_by_size,
                              [String(selectedSize)]: rule,
                            },
                          }
                        : { ...value, playoff: rule },
                    )
                  }
                />
              </View>
            )}
          </View>
        ))}
      </View>
      {unsupported && (
        <AppText
          accessibilityRole="alert"
          className="mb-3 mt-3 text-[12px] leading-5 text-muted"
        >
          Update the saved scoring format before starting. Pools support one or
          two games per matchup. Playoffs use one game.
        </AppText>
      )}
    </>
  );
}
