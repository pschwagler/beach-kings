import OfflineBanner from '@/components/ui/OfflineBanner';
import React from "react";
import { Linking, Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import type { TeamTournament } from "@beach-kings/shared";
import TournamentFaq from "./TournamentFaq";
import AppText from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import TopNav from "@/components/ui/TopNav";
import { routes } from "@/lib/navigation";
import { tournamentPlan } from "@/features/tournaments/presentation";
import { poolFormat, poolSizes } from "@/features/tournaments/formats";
import { formatRules } from "./TournamentMatchBoard";
import TournamentArrivalNotes from "./TournamentArrivalNotes";
import { eventDate, eventTime } from "./TournamentViewParts";

export function TournamentArrival({ event }: { event: TeamTournament }) {
  const router = useRouter();
  const directions = () => {
    if (event.latitude != null && event.longitude != null) {
      void Linking.openURL(`https://maps.google.com/?q=${event.latitude},${event.longitude}`).catch(() => {
        if (event.court_id != null) router.push(routes.court(event.court_id));
      });
    } else if (event.court_id != null) router.push(routes.court(event.court_id));
  };
  return (
    <View className="mx-4 mt-4 rounded-xl border border-divider bg-surface p-4">
      <AppText className="text-[16px] font-bold text-default">
        {eventDate(event.starts_at)}
      </AppText>
      <AppText className="mt-1 text-[14px] text-default">
        Starts {eventTime(event.starts_at)} · Ends{" "}
        {eventTime(event.expected_ends_at)}
      </AppText>
      <AppText className="mt-2 text-[14px] font-semibold text-default">
        {event.location_name || "Location not set"}
      </AppText>
      {(event.court_id != null || event.latitude != null) && (
        <Button
          title="Directions to meeting spot"
          variant="ghost"
          onPress={directions}
        />
      )}
    </View>
  );
}
export default function TournamentDetailsSheet({
  event,
  visible,
  onClose,
}: {
  event: TeamTournament;
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const plan = tournamentPlan(
    event.teams.length,
    event.court_names.length,
    event.slot_minutes,
  );
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-page" edges={["top"]}>
        <OfflineBanner visible={visible} />
        <TopNav
          title="Tournament details"
          rightAction={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close tournament details"
              onPress={onClose}
              className="min-h-[44px] min-w-[44px] justify-center"
            >
              <AppText className="font-semibold text-inverse">Done</AppText>
            </Pressable>
          }
        />
        <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
          <AppText
            accessibilityRole="header"
            className="mx-4 mt-4 text-[22px] font-bold text-default"
          >
            {event.name}
          </AppText>
          <TournamentArrival event={event} />
          {!!event.address && (
            <AppText className="mx-4 mt-3 text-[14px] text-muted">
              {event.address}
            </AppText>
          )}
          <TournamentArrivalNotes event={event} />
          <View className="mx-4 mt-5 gap-2">
            <AppText className="text-[16px] font-bold text-default">
              Current format
            </AppText>
            <AppText className="text-[14px] text-default">{plan.label}</AppText>
            <AppText className="text-[13px] text-muted">
              {plan.minimumPoolMatches} pool matches per team minimum
            </AppText>
            {event.stage_formats ? (
              <>
                {poolSizes(event.teams.length).map((size) => (
                  <AppText key={size} className="text-[13px] text-muted">
                    {size}-team pools:{" "}
                    {formatRules(poolFormat(event.stage_formats!, size))}
                  </AppText>
                ))}
                <AppText className="text-[13px] text-muted">
                  Playoffs: {formatRules(event.stage_formats.playoff)}
                </AppText>
              </>
            ) : (
              <AppText className="text-[13px] text-muted">
                One game to {event.pool_score_target} · win by 2
              </AppText>
            )}
            <AppText className="mt-3 text-[16px] font-bold text-default">
              Court setup
            </AppText>
            <AppText className="text-[14px] text-default">
              {event.court_names.join(" · ")}
            </AppText>
            <Button
              title={`Organizer ${event.director.name}`}
              variant="ghost"
              onPress={() => {
                onClose();
                if (event.director.id != null)
                  router.push(routes.player(event.director.id));
              }}
            />
          </View>
          <TournamentFaq event={event} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
