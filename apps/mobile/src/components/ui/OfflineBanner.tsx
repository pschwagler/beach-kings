import React, { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import AppText from '@/components/ui/AppText';
import { useIsOnline } from '@/infrastructure/query/useIsOnline';

const OFFLINE_MESSAGE = 'You’re offline. Reconnect to get the latest updates.';
const surfaces: symbol[] = [];
const listeners = new Set<() => void>();
const activeSurface = () => surfaces[surfaces.length - 1];
const publishSurface = () => listeners.forEach(listener => listener());
const subscribeSurface = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function OfflineAnnouncement(): null {
  const isOnline = useIsOnline();
  useEffect(() => {
    if (!isOnline && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibilityWithOptions(OFFLINE_MESSAGE, { queue: true });
    }
  }, [isOnline]);
  return null;
}

export default function OfflineBanner({
  message = OFFLINE_MESSAGE,
  topInset = 0,
  base = false,
  visible = true,
}: {
  readonly message?: string;
  readonly topInset?: number;
  readonly base?: boolean;
  readonly visible?: boolean;
}): React.ReactNode {
  const isOnline = useIsOnline();

  const [surface] = useState(() => Symbol('offline banner'));
  const active = useSyncExternalStore(subscribeSurface, activeSurface);
  useLayoutEffect(() => {
    if (!visible) return;
    // The root surface has lower priority than any presented sheet.
    if (base) surfaces.unshift(surface);
    else surfaces.push(surface);
    publishSurface();
    return () => {
      surfaces.splice(surfaces.indexOf(surface), 1);
      publishSurface();
    };
  }, [base, surface, visible]);

  if (!visible || isOnline || active !== surface) return null;
  return (
    <View accessibilityLiveRegion="polite" className="bg-info-tint" style={{ paddingTop: topInset }}>
      <AppText testID="offline-banner" className="px-lg py-sm text-sm text-default">
        {message}
      </AppText>
    </View>
  );
}
