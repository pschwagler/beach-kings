/** One venue, with an optional event-specific meeting spot. */
import React from "react";
import { Keyboard, Platform, Pressable, TextInput, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import AppText from "@/components/ui/AppText";
import { MapPinIcon } from "@/components/ui/icons";
import { usePaletteColors } from "@/theme/usePaletteColors";
import { singlePinRegion } from "@/utils/mapRegion";
import type { TournamentPin } from "./TournamentLocationPicker";

interface Props {
  readonly name: string;
  readonly address: string;
  readonly pin: TournamentPin | null;
  readonly onChangeName: (name: string) => void;
  readonly onChooseCourt: () => void;
  readonly onOpenMap: () => void;
}

export default function TournamentVenueFields({
  name,
  address,
  pin,
  onChangeName,
  onChooseCourt,
  onOpenMap,
}: Props): React.ReactNode {
  const palette = usePaletteColors();
  return (
    <View className="mb-3 overflow-hidden rounded-xl border border-divider bg-surface">
      <View className="px-4 pt-2">
        <AppText className="py-2 text-[13px] font-semibold text-default">
          Location name (optional)
        </AppText>
        <TextInput
          testID="tournament-location"
          accessibilityLabel="Location name"
          value={name}
          onChangeText={onChangeName}
          placeholder="e.g. Ocean Beach — north nets"
          placeholderTextColor={palette.textTertiary}
          maxLength={160}
          returnKeyType="done"
          onSubmitEditing={Keyboard.dismiss}
          inputAccessoryViewID={
            Platform.OS === "ios" ? "tournament-setup-keyboard" : undefined
          }
          className="min-h-[48px] text-[16px] font-semibold text-default"
        />
        <Pressable
          testID="tournament-choose-court"
          accessibilityRole="button"
          onPress={onChooseCourt}
          className="min-h-[44px] justify-center active:opacity-70"
        >
          <AppText className="text-[13px] font-semibold text-brand-teal">
            Choose a saved Court
          </AppText>
          <AppText className="mb-2 text-[12px] text-muted">
            Optional · fills in the name and meeting spot
          </AppText>
        </Pressable>
        {!!address && (
          <AppText className="mb-3 text-[13px] leading-5 text-muted">
            {address}
          </AppText>
        )}
      </View>
      <Pressable
        testID="tournament-set-pin"
        accessibilityRole="button"
        accessibilityLabel={
          pin
            ? "Adjust meeting spot on map"
            : "Find meeting spot on map, optional"
        }
        onPress={onOpenMap}
        className="overflow-hidden border-t border-divider bg-elevated active:opacity-80"
      >
        {pin ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ height: 150 }}
          >
            <MapView
              key={`${pin.latitude}:${pin.longitude}`}
              style={{ flex: 1 }}
              initialRegion={singlePinRegion(pin)}
              scrollEnabled={false}
              zoomEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              toolbarEnabled={false}
            >
              <Marker
                coordinate={pin}
                pinColor={palette.brandGold}
                title="Meeting spot"
              />
            </MapView>
            <View className="absolute bottom-3 right-3 rounded-full bg-surface px-3 py-2">
              <AppText className="text-[12px] font-semibold text-brand-teal">
                Adjust meeting spot
              </AppText>
            </View>
          </View>
        ) : (
          <View className="min-h-[84px] flex-row items-center gap-3 px-4 py-4">
            <View className="h-10 w-10 items-center justify-center rounded-full border border-divider bg-surface">
              <MapPinIcon size={21} color={palette.brandTeal} />
            </View>
            <View className="flex-1">
              <AppText className="text-[14px] font-semibold text-brand-teal">
                Find on map
              </AppText>
              <AppText className="mt-1 text-[12px] text-muted">
                Optional · help players find your nets
              </AppText>
            </View>
            <AppText className="text-[20px] text-muted">›</AppText>
          </View>
        )}
      </Pressable>
    </View>
  );
}
