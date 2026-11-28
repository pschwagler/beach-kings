import React from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import AppText from '@/components/ui/AppText';
import { ChevronRightIcon } from '@/components/ui/icons';
import { usePaletteColors } from '@/theme/usePaletteColors';
import { hapticLight, hapticMedium } from '@/utils/haptics';

// The ready frame occupies the upper-left tile of the toss animation.
const choiceArt = require('../../../../assets/tournaments/coin-heads.png');

export default function TournamentCoinButton({ commit = false, loading = false, onPress }: {
  commit?: boolean;
  loading?: boolean;
  onPress: () => void;
}) {
  const palette = usePaletteColors();
  const label = commit ? 'Flip the coin' : 'Use a coin flip';
  const ink = palette.onBrandGold;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: loading, busy: loading }} disabled={loading}
      onPress={() => {
        void (commit ? hapticMedium() : hapticLight());
        onPress();
      }}
      style={{ backgroundColor: ink, borderRadius: 12 }}>
      {({ pressed }) => (
        <View className="flex-row items-center gap-3 overflow-hidden"
          style={{
            minHeight: commit ? 54 : 68, borderRadius: 12, borderWidth: 1,
            paddingHorizontal: commit ? 16 : 8, paddingVertical: commit ? 8 : 6,
            borderColor: ink,
            backgroundColor: palette.brandGold,
            justifyContent: commit ? 'center' : 'flex-start',
            marginTop: pressed ? 2 : 0, marginBottom: pressed ? 0 : 2,
          }}>
          {loading ? <ActivityIndicator color={ink} /> : <>
            {!commit ? (
              <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                className="overflow-hidden rounded-md" style={{ width: 76, height: 52, backgroundColor: palette.bgNav }}>
                <Image source={choiceArt} resizeMode="stretch" resizeMethod="scale" fadeDuration={0}
                  style={{ position: 'absolute', width: 1440, height: 504, left: -73, top: -22 }} />
              </View>
            ) : <Svg width={36} height={32} viewBox="0 0 30 26" accessible={false}>
              {/* Stepped rim, raised centre and two short trails echo the sprite in flight. */}
              <Path fill={ink} d="M1 17h5v2H1z M4 21h6v2H4z"/>
              <Path fill={ink} d="M14 2h9v2h3v3h2v9h-2v3h-3v2h-9v-2h-3v-3H9V7h2V4h3z"/>
              <Path fill={palette.brandGold} d="M14 4h8v2h3v3h1v6h-2v3h-3v1h-7v-2h-2v-3h-1V8h2V6h1z"/>
              <Path fill={ink} d="M16 7h2v3h3V7h2v9h-2v-4h-3v4h-2z"/>
              <Path fill={palette.textInverse} d="M14 5h5v1h-5z M12 7h2v2h-2z"/>
            </Svg>}
            <AppText family="display" weight="bold" className="shrink text-[21px]"
              style={{ color: ink }}>{label}</AppText>
            {!commit && <View className="ml-auto pr-2"><ChevronRightIcon size={18} color={ink} /></View>}
          </>}
        </View>
      )}
    </Pressable>
  );
}
