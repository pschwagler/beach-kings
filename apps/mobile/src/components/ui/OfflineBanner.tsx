import React, { useEffect } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import AppText from '@/components/ui/AppText';
import { useIsOnline } from '@/infrastructure/query/useIsOnline';

const MESSAGE = 'You’re offline. Reconnect to get the latest updates.';

export default function OfflineBanner({ topInset = 0 }: { readonly topInset?: number }): React.ReactNode {
  const isOnline = useIsOnline();

  useEffect(() => {
    if (!isOnline && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibilityWithOptions(MESSAGE, { queue: true });
    }
  }, [isOnline]);

  return (
    <View accessibilityLiveRegion="polite" className="bg-info-tint" style={{ paddingTop: isOnline ? 0 : topInset }}>
      {!isOnline && (
        <AppText testID="offline-banner" className="px-lg py-sm text-sm text-default">
          {MESSAGE}
        </AppText>
      )}
    </View>
  );
}
