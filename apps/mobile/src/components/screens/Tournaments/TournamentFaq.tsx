import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { tournamentFaq, type TeamTournament } from "@beach-kings/shared";
import AppText from "@/components/ui/AppText";

export default function TournamentFaq({ event }: { event: TeamTournament }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <View className="mx-4 mt-6">
      <AppText
        accessibilityRole="header"
        className="mb-2 text-[16px] font-bold text-default"
      >
        Tournament FAQ
      </AppText>
      {tournamentFaq(event).map(({ question, answer }) => {
        const open = expanded === question;
        return (
          <View key={question} className="border-t border-divider">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={question}
              accessibilityState={{ expanded: open }}
              onPress={() => setExpanded(open ? null : question)}
              className="min-h-[48px] flex-row items-center justify-between gap-3 py-2"
            >
              <AppText className="flex-1 font-semibold text-default">
                {question}
              </AppText>
              <AppText className="text-lg text-brand-teal">
                {open ? "−" : "+"}
              </AppText>
            </Pressable>
            {open && (
              <AppText className="pb-3 text-[14px] leading-5 text-muted">
                {answer}
              </AppText>
            )}
          </View>
        );
      })}
    </View>
  );
}
