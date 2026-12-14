/** Event-specific pin: searching and moving it never edits the shared Court. */
import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import TopNav from '@/components/ui/TopNav';
import { courtQueries } from '@/features/courts/queries';
import { usePaletteColors } from '@/theme/usePaletteColors';
import { DEFAULT_REGION, singlePinRegion } from '@/utils/mapRegion';

export interface TournamentPin { readonly latitude: number; readonly longitude: number }
interface Props {
  readonly initialPin: TournamentPin | null;
  readonly initialAddress: string;
  readonly defaultCenter?: TournamentPin;
  readonly onClose: () => void;
  readonly onSave: (pin: TournamentPin | null, address: string) => void;
}

export default function TournamentLocationPicker({ initialPin, initialAddress, defaultCenter, onClose, onSave }: Props): React.ReactNode {
  const palette = usePaletteColors();
  const map = useRef<MapView>(null);
  const [pin, setPin] = useState(initialPin);
  const [address, setAddress] = useState(initialAddress);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);
  // Search bias stays anchored to the opening location rather than changing
  // the query key for every map drag.
  const results = useQuery(courtQueries.places(debouncedSearch, initialPin ?? defaultCenter ?? null));
  const center = initialPin ?? defaultCenter;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="tournament-location-picker">
        <TopNav title="Meeting spot" showBack onBack={onClose} />
        <OfflineBanner />
        <View className="px-4 pb-3 pt-3">
          <TextInput
            accessibilityLabel="Search an address or place"
            testID="tournament-place-search"
            value={search}
            onChangeText={setSearch}
            placeholder="Search a beach or address"
            placeholderTextColor={palette.textTertiary}
            returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss}
            className="min-h-[48px] rounded-xl border border-divider bg-surface px-4 text-[15px] text-default"
          />
          <AppText className="mt-2 text-[12px] text-muted">Search for a beach or address, then tap the map to place the pin.</AppText>
        </View>
        {debouncedSearch.length >= 2 && (
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 210 }} className="border-b border-divider">
            {results.isFetching && <ActivityIndicator color={palette.brandTeal} className="py-3" />}
            {results.isError && <View className="px-4 py-2"><AppText accessibilityRole="alert" className="text-[13px] leading-5 text-muted">Address search is unavailable. You can still choose a spot on the map.</AppText><Pressable accessibilityRole="button" accessibilityLabel="Retry address search" onPress={() => { void results.refetch(); }} className="min-h-[44px] justify-center"><AppText className="text-[13px] font-semibold text-brand-teal">Try search again</AppText></Pressable></View>}
            {!results.isFetching && !results.isError && results.data?.length === 0 && <AppText className="px-4 py-3 text-[13px] text-muted">No places found. Try another address or tap the map.</AppText>}
            {results.data?.map((place) => (
              <Pressable key={place.id} accessibilityRole="button" onPress={() => {
                const next = { latitude: place.latitude, longitude: place.longitude };
                setPin(next);
                setAddress([place.primary_text, place.secondary_text].filter(Boolean).join(', ').slice(0, 300));
                setSearch('');
                setDebouncedSearch('');
                Keyboard.dismiss();
                map.current?.animateToRegion(singlePinRegion(next), 300);
              }} className="min-h-[56px] justify-center border-t border-divider px-4 py-2">
                <AppText className="text-[14px] font-semibold text-default">{place.primary_text}</AppText>
                {!!place.secondary_text && <AppText className="mt-1 text-[12px] text-muted">{place.secondary_text}</AppText>}
              </Pressable>
            ))}
          </ScrollView>
        )}
        <MapView
          ref={map}
          testID="tournament-pin-map"
          style={{ flex: 1 }}
          initialRegion={center ? singlePinRegion(center) : DEFAULT_REGION}
          onPress={(event) => { Keyboard.dismiss(); setPin(event.nativeEvent.coordinate); setAddress(''); }}
        >
          {pin && <Marker coordinate={pin} draggable title="Tournament meeting spot" accessibilityLabel="Tournament meeting spot. Drag to adjust." pinColor={palette.brandGold} onDragEnd={(event) => { setPin(event.nativeEvent.coordinate); setAddress(''); }} />}
        </MapView>
        <View className="border-t border-divider bg-surface px-4 pb-3 pt-3">
          <AppText className="mb-3 text-[12px] text-muted">{pin ? address || 'Meeting spot selected · drag the marker to adjust' : 'Tap the map to choose where players should meet.'}</AppText>
          <View className="flex-row gap-3">
            <View className="flex-1"><Button title="Cancel" variant="outline" onPress={onClose} testID="tournament-cancel-pin" /></View>
            <View className="flex-1"><Button title="Use this spot" onPress={() => onSave(pin, address)} disabled={!pin} testID="tournament-save-pin" /></View>
          </View>
          {initialPin && <Pressable accessibilityRole="button" onPress={() => onSave(null, '')} className="min-h-[44px] items-center justify-center"><AppText className="font-semibold text-muted">Remove meeting spot</AppText></Pressable>}
        </View>
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
