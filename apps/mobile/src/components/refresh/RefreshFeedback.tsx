import React from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import AppText from '@/components/ui/AppText';
import { usePaletteColors } from '@/theme/usePaletteColors';
import { useReducedMotion } from '@/hooks/useReducedMotion';

export interface RefreshState {
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}

const styles = StyleSheet.create({
  accessibilityTarget: { position: 'absolute', top: 0, right: 0, width: 44, height: 44 },
});

export function RefreshAccessibilityAction({ state, label }: { state: RefreshState; label: string }) {
  const activate = () => {
    if (!state.refreshing) state.onRefresh();
  };

  // Give assistive technology a focus target without grouping the scroll view's
  // children or intercepting normal touches in the list.
  return (
    <Pressable
      accessible
      importantForAccessibility="yes"
      pointerEvents="none"
      style={styles.accessibilityTarget}
      accessibilityRole="button"
      accessibilityLabel={`Refresh ${label}`}
      accessibilityState={{ busy: state.refreshing, disabled: state.refreshing }}
      onPress={activate}
      onAccessibilityTap={activate}
      accessibilityActions={Platform.OS === 'android' ? [{ name: 'activate' }] : undefined}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'activate') activate();
      }}
    />
  );
}

export function RefreshOverlay({ state, pull, testID = 'refresh-indicator' }: {
  state: RefreshState; pull: 'idle' | 'pulling' | 'armed'; testID?: string;
}) {
  const palette = usePaletteColors();
  const reduced = useReducedMotion();
  if (Platform.OS !== 'ios' || (!state.refreshing && pull === 'idle')) return null;
  // Keep this sibling above native list rows without changing content geometry.
  return <View pointerEvents="none" testID={testID} style={{ zIndex: 1 }} className="absolute top-sm self-center flex-row items-center gap-sm rounded-full border border-divider bg-surface px-md py-sm">
    {state.refreshing && !reduced && <ActivityIndicator color={palette.brandTeal} size="small" />}
    <AppText accessibilityLiveRegion="polite" className="text-footnote text-default">
      {state.refreshing ? 'Refreshing…' : pull === 'armed' ? 'Release to refresh' : 'Pull to refresh'}
    </AppText>
  </View>;
}
