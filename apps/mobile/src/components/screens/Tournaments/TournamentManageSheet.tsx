import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { TeamTournament } from "@beach-kings/shared";

import AppText from "@/components/ui/AppText";
import Button from "@/components/ui/Button";
import TopNav from "@/components/ui/TopNav";
import { organizerActionCopy, type OrganizerProgress } from "@/features/tournaments/organizer";
import { FixtureRow, SectionHeading } from "./TournamentViewParts";

export default function TournamentManageSheet({
  event,
  visible,
  progress,
  error,
  busy,
  onClose,
  onDismiss,
  onMatch,
  onAction,
  onEdit,
  onSeed,
  onCancel,
  onSchedule,
  onStandings,
  onBracket,
}: {
  event: TeamTournament;
  visible: boolean;
  progress: OrganizerProgress;
  error: string | null;
  busy: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onMatch: (id: number) => void;
  onAction: () => void;
  onEdit: () => void;
  onSeed: () => void;
  onCancel: () => void;
  onSchedule: () => void;
  onStandings: () => void;
  onBracket: () => void;
}) {
  const [reviewCancellation, setReviewCancellation] = useState(false);
  const close = () => {
    setReviewCancellation(false);
    onClose();
  };
  const { state } = event;
  const { summary, detail, action, blockers = [], unfinishedMatchups = [] } = progress;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
      onDismiss={onDismiss}
    >
      <SafeAreaView className="flex-1 bg-page" edges={["top"]} testID="tournament-manage-sheet">
        <OfflineBanner visible={visible} />
        <TopNav
          title="Manage tournament"
          rightAction={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close tournament management"
              onPress={close}
              className="min-h-[44px] min-w-[44px] justify-center"
            >
              <AppText className="font-semibold text-inverse">Done</AppText>
            </Pressable>
          }
        />
        <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
          {state === "READY" && reviewCancellation ? (
            <View className="mx-4 mt-4 gap-3 rounded-xl border border-divider bg-surface p-4">
              <AppText accessibilityRole="header" className="text-[18px] font-bold text-default">Cancel tournament?</AppText>
              <AppText className="text-[14px] text-muted">{event.name} will be marked as cancelled and play will not start.</AppText>
              <Button title="Keep tournament" variant="outline" onPress={() => setReviewCancellation(false)} />
              <Button title="Continue" variant="secondary" disabled={busy} onPress={() => {
                setReviewCancellation(false);
                onCancel();
              }} />
            </View>
          ) : <>
          <View className="mx-4 mt-4 gap-3 rounded-xl border border-divider bg-surface p-4">
            <AppText accessibilityRole="header" className="text-[18px] font-bold text-default">
              {summary}
            </AppText>
            {detail && <AppText className="text-[14px] text-muted">{detail}</AppText>}
            {error && <AppText accessibilityRole="alert" className="text-[13px] text-danger">{error}</AppText>}
            {blockers.map((blocker) => (
              <AppText key={blocker} className="text-[13px] text-warning">{blocker}</AppText>
            ))}
            {action && (
              <Button
                title={organizerActionCopy(action).label}
                variant="secondary"
                onPress={onAction}
                loading={busy}
                disabled={blockers.length > 0}
                testID="tournament-organizer-action"
              />
            )}
            {state === "READY" && (
              <>
                <Button title="Edit setup" variant="outline" testID="tournament-edit-setup" onPress={onEdit} disabled={busy} />
                <Button title="Seed teams" variant="outline" testID="tournament-manage-seed" onPress={onSeed} disabled={busy} />
                <Button title="Cancel tournament" variant="ghost" onPress={() => setReviewCancellation(true)} disabled={busy} />
              </>
            )}
            {(state === "POOL_PLAY" || state === "POOL_REVIEW") && (
              <>
                <Button title="View all matches" variant="outline" testID="tournament-manage-matches" onPress={onSchedule} />
                <Button title="Review pool standings" variant="outline" onPress={onStandings} />
              </>
            )}
            {(state === "PLAYOFFS" || state === "COMPLETE") && (
              <Button title="View bracket" variant="outline" onPress={onBracket} />
            )}
          </View>
          {unfinishedMatchups.length > 0 && (
            <>
              <SectionHeading>
                {unfinishedMatchups.length === 1 ? "Unfinished matchup" : "Unfinished matchups"}
              </SectionHeading>
              <View className="mx-4 overflow-hidden rounded-xl border border-divider" testID="tournament-manage-unfinished">
                {unfinishedMatchups.map((fixture) => (
                  <FixtureRow key={fixture.id} event={event} fixture={fixture} onPress={() => onMatch(fixture.id)} />
                ))}
              </View>
            </>
          )}
          </>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
