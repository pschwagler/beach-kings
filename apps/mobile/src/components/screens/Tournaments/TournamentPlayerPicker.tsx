/** Uses the normal relevance-ranked player search; guest entry is local until Create. */

import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { PlayerSearchItem } from "@beach-kings/shared";

import AppText from "@/components/ui/AppText";
import Avatar from "@/components/ui/Avatar";
import TopNav from "@/components/ui/TopNav";
import { XIcon } from "@/components/ui/icons";
import { useAuth } from "@/contexts/AuthContext";
import { sessionQueries } from "@/features/sessions/queries";
import { playerQueries } from "@/features/player/queries";
import { usePaletteColors } from "@/theme/usePaletteColors";

export interface SelectedTournamentPlayer {
  readonly id?: number;
  readonly guest_name?: string;
  readonly name: string;
  readonly avatar?: string | null;
}

interface Props {
  readonly visible: boolean;
  readonly selectedIds: readonly number[];
  readonly teamNumber?: number;
  readonly playerNumber?: 1 | 2;
  readonly partner?: SelectedTournamentPlayer | null;
  readonly onClose: () => void;
  readonly onSelect: (player: SelectedTournamentPlayer) => void;
}

function displayName(player: PlayerSearchItem): string {
  return player.full_name ?? `${player.first_name} ${player.last_name}`.trim();
}

export default function TournamentPlayerPicker({
  visible,
  selectedIds,
  teamNumber,
  playerNumber,
  partner,
  onClose,
  onSelect,
}: Props): React.ReactNode {
  const [search, setSearch] = useState("");
  const searchInput = useRef<TextInput>(null);
  const { user } = useAuth();
  const palette = usePaletteColors();
  const query = useQuery(
    sessionQueries.playerSearch(user?.id ?? 0, null, search, null, visible),
  );
  const currentPlayer = useQuery(playerQueries.me(user?.id ?? 0, visible));
  const self = currentPlayer.data;
  const selfName = self?.full_name ?? self?.name ?? "";
  const showSelf =
    self != null &&
    (!search.trim() ||
      selfName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const guestName = search.trim().replace(/\s+/g, " ");
  const choose = (player: SelectedTournamentPlayer) => {
    setSearch("");
    onSelect(player);
  };
  const close = () => {
    Keyboard.dismiss();
    setSearch("");
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={close}
      onShow={() => searchInput.current?.focus()}
      presentationStyle="fullScreen"
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <SafeAreaView
          className="flex-1 bg-page"
          edges={["top", "bottom"]}
          testID="tournament-player-picker"
        >
          <OfflineBanner visible={visible} />
          <TopNav
            title={partner ? "Choose a partner" : "Choose player"}
            leftAction={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close player picker"
                onPress={close}
                className="min-h-[44px] min-w-[44px] items-center justify-center"
              >
                <XIcon size={20} color={palette.textInverse} />
              </Pressable>
            }
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            className="flex-1"
          >
            <View className="px-4 pt-3 pb-3">
              {teamNumber != null && (
                <View className="mb-3">
                  <AppText className="text-[13px] text-muted">
                    Team {teamNumber} ·{" "}
                    {partner
                      ? "Choose their partner"
                      : `Player ${playerNumber ?? 1} of 2`}
                  </AppText>
                  {partner && (
                    <View className="mt-2 flex-row items-center gap-2">
                      <Avatar
                        name={partner.name}
                        imageUrl={partner.avatar}
                        colorSeed={partner.id ?? partner.name}
                        size="sm"
                      />
                      <AppText className="flex-1 text-[15px] font-semibold text-default">
                        {partner.name}
                      </AppText>
                      <AppText className="text-[12px] text-muted">
                        Added
                      </AppText>
                    </View>
                  )}
                </View>
              )}
              <TextInput
                ref={searchInput}
                testID="tournament-player-search"
                value={search}
                maxLength={100}
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
                autoCorrect={false}
                onChangeText={setSearch}
                placeholder="Search players by name"
                placeholderTextColor={palette.textTertiary}
                accessibilityLabel="Search players by name"
                className="min-h-[48px] rounded-xl border border-divider bg-surface px-4 text-[15px] text-default"
              />
              <AppText className="mt-2 text-[12px] text-muted">
                Find a player, or enter a name to add a guest.
              </AppText>
              {showSelf && (
                <Pressable
                  testID="tournament-add-yourself"
                  accessibilityRole="button"
                  accessibilityLabel={`Add yourself: ${selfName}`}
                  accessibilityState={{
                    disabled: selectedIds.includes(self.id),
                  }}
                  disabled={selectedIds.includes(self.id)}
                  onPress={() =>
                    choose({
                      id: self.id,
                      name: selfName,
                      avatar: self.profile_picture_url,
                    })
                  }
                  className={`mt-2 min-h-[60px] flex-row items-center gap-3 border-b border-divider ${selectedIds.includes(self.id) ? "opacity-50" : ""}`}
                >
                  <Avatar
                    name={selfName}
                    imageUrl={self.profile_picture_url}
                    colorSeed={self.id}
                    size="md"
                  />
                  <View className="flex-1">
                    <AppText className="text-[15px] font-semibold text-default">
                      {selfName} (you)
                    </AppText>
                    <AppText className="text-[12px] text-muted">
                      {selectedIds.includes(self.id)
                        ? "Already added"
                        : "Add yourself to a team"}
                    </AppText>
                  </View>
                </Pressable>
              )}
              {guestName.length >= 2 && (
                <Pressable
                  testID="tournament-add-guest"
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${guestName} as a guest player`}
                  onPress={() =>
                    choose({ guest_name: guestName, name: guestName })
                  }
                  className="mt-2 min-h-[60px] justify-center border-b border-divider"
                >
                  <AppText className="text-[15px] font-semibold text-brand-teal">
                    Add “{guestName}” as a guest
                  </AppText>
                  <AppText className="mt-1 text-[12px] text-muted">
                    No app account or phone is needed.
                  </AppText>
                </Pressable>
              )}
            </View>
            {query.isPending ? (
              <View className="flex-1 items-center justify-center">
                <ActivityIndicator color={palette.brandTeal} />
              </View>
            ) : shouldShowQueryError(query) ? (
              <View className="px-4 py-6">
                <AppText className="text-[14px] text-default">
                  Player search is unavailable. Try again.
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    void query.refetch();
                  }}
                  className="min-h-[44px] justify-center"
                >
                  <AppText className="font-semibold text-brand-teal">
                    Retry search
                  </AppText>
                </Pressable>
              </View>
            ) : (
              <FlatList
                data={(query.data?.items ?? []).filter(
                  (player) => player.id !== self?.id,
                )}
                keyExtractor={(player) => String(player.id)}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                ListEmptyComponent={
                  <AppText className="px-4 py-6 text-[14px] text-muted">
                    {guestName
                      ? "No matching players. You can add this person as a guest above."
                      : "Search for a player to add to this team."}
                  </AppText>
                }
                renderItem={({ item }) => {
                  const chosen = selectedIds.includes(item.id);
                  return (
                    <Pressable
                      testID={`tournament-player-${item.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: chosen }}
                      disabled={chosen}
                      onPress={() =>
                        choose({
                          id: item.id,
                          name: displayName(item),
                          avatar: item.profile_picture_url,
                        })
                      }
                      className={`min-h-[60px] flex-row items-center gap-3 border-b border-divider bg-surface px-4 ${chosen ? "opacity-50" : ""}`}
                    >
                      <Avatar
                        name={displayName(item)}
                        imageUrl={item.profile_picture_url}
                        colorSeed={item.id}
                        size="md"
                      />
                      <View className="flex-1">
                        <AppText className="text-[15px] font-semibold text-default">
                          {displayName(item)}
                        </AppText>
                        {item.is_guest && (
                          <AppText className="text-[12px] text-muted">
                            Guest profile
                          </AppText>
                        )}
                      </View>
                      {chosen && (
                        <AppText className="text-[12px] text-muted">
                          Added
                        </AppText>
                      )}
                    </Pressable>
                  );
                }}
              />
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
