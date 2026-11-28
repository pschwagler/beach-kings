import React from "react";
import { Pressable, View } from "react-native";
import AppText from "@/components/ui/AppText";

export default function TournamentOrganizerPanel({
  summary,
  onManage,
}: {
  summary: string;
  onManage: () => void;
}) {
  return (
    <View
      testID="tournament-organizer-panel"
      className="mx-4 mt-4 flex-row flex-wrap items-center justify-between gap-x-3 rounded-xl border border-divider bg-surface px-4 py-2"
    >
      <View className="shrink py-1">
        <AppText className="text-[12px] font-semibold text-brand-teal">
          Organizer
        </AppText>
        <AppText className="mt-1 text-[14px] font-semibold text-default">
          {summary}
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        testID="tournament-manage"
        onPress={onManage}
        className="min-h-[44px] justify-center active:opacity-70"
      >
        <AppText className="text-[14px] font-semibold text-brand-teal">
          Manage tournament
        </AppText>
      </Pressable>
    </View>
  );
}
