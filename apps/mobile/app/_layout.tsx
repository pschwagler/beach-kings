import '../global.css';

import React, { useEffect, useCallback, useMemo } from 'react';
import { Stack, SplashScreen, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import AuthProvider, { useAuth } from '@/contexts/AuthContext';
import OfflineBanner from '@/components/ui/OfflineBanner';
import { FeedbackDraftProvider } from '@/components/screens/Settings/FeedbackDraftContext';
import SigninEmailPrompt from '@/features/auth/SigninEmailPrompt';
import ThemeProvider, { useTheme } from '@/contexts/ThemeContext';
import { NotificationTransport } from '@/features/notifications';
import NativePushProvider from '@/features/notifications/NativePushProvider';
import {
  createQueryClient,
  PrivateQueryCacheGuard,
  subscribeQueryLifecycle,
} from '@/infrastructure/query';
import ToastProvider from '@/contexts/ToastContext';
import ErrorBoundary from '@/lib/ErrorBoundary';
import { setTelemetryRoute } from '@/telemetry/sentry';

// Fonts are embedded at build time by the expo-font config plugin. Keep the
// splash visible only until the provider tree and navigation are mounted.
SplashScreen.preventAutoHideAsync();

/**
 * Inner layout that consumes ThemeContext for dynamic StatusBar.
 * Must be a child of ThemeProvider to call useTheme().
 */
function RootLayoutInner({ onReady }: { readonly onReady: () => void }): React.ReactNode {
  const { isDark } = useTheme();
  const { isAuthenticated, user } = useAuth();
  const { top } = useSafeAreaInsets();
  const pathname = usePathname();

  useEffect(() => {
    onReady();
  }, [onReady]);

  useEffect(() => {
    setTelemetryRoute(pathname);
  }, [pathname]);

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {isAuthenticated && user?.moderation_status === 'active' && pathname !== '/settings/feedback' && (
        <OfflineBanner topInset={top} />
      )}
      {/*
        Root stack. Making the root a real <Stack> (not a bare <Slot />) is what
        gives the app a single, shared back-history: pushing a `(stack)` detail
        screen stacks it OVER the still-mounted `(tabs)`, so `router.back()`
        pops back to whichever tab the user came from. See docs/navigation.md.

          - (tabs)/(auth): lateral swaps driven by the auth guard (router.replace)
            — no back-swipe out of them (gestureEnabled: false), fade transition.
          - (stack): detail screens pushed over the tabs — iOS swipe-to-dismiss
            and slide-from-right feel.
      */}
      <SafeAreaProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen
            name="(auth)"
            options={{ gestureEnabled: false, animation: 'fade' }}
          />
          <Stack.Screen
            name="(account)"
            options={{ gestureEnabled: false, animation: 'fade' }}
          />
          <Stack.Screen
            name="(tabs)"
            options={{ gestureEnabled: false, animation: 'fade' }}
          />
          <Stack.Screen name="(stack)" options={{ animation: 'slide_from_right' }} />
        </Stack>
      </SafeAreaProvider>
      <SigninEmailPrompt />
    </>
  );
}

function RootLayout(): React.ReactNode {
  const queryClient = useMemo(() => createQueryClient(), []);

  useEffect(() => subscribeQueryLifecycle(), []);

  const handleReady = useCallback(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthProvider>
              <PrivateQueryCacheGuard>
                <ToastProvider>
                  <NativePushProvider>
                    <NotificationTransport />
                    <FeedbackDraftProvider>
                      <ErrorBoundary>
                        <RootLayoutInner onReady={handleReady} />
                      </ErrorBoundary>
                    </FeedbackDraftProvider>
                  </NativePushProvider>
                </ToastProvider>
              </PrivateQueryCacheGuard>
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

export default RootLayout;
