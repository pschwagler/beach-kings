import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import AppText from '@/components/ui/AppText';
import TopNav from '@/components/ui/TopNav';
import { useFeatureFlag } from '@/features/feature-flags/queries';
import { PUBLIC_WEB_ORIGIN } from '@/config/publicWebOrigin';
import { routes } from '@/lib/navigation';

export default function TournamentHubScreen() {
  const router = useRouter();
  const kob = useFeatureFlag('kob_tournaments');
  const creation = useFeatureFlag('kob_tournament_creation');
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const openKob = async () => {
    setOpening(true);
    setError(null);
    try { await WebBrowser.openBrowserAsync(`${PUBLIC_WEB_ORIGIN}/kob/create`); }
    catch { setError('Could not open KOB. Please try again.'); }
    finally { setOpening(false); }
  };
  const kobEnabled = kob.enabled && creation.enabled;
  return <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="tournament-hub-screen">
    <TopNav title="Tournaments" showBack />
    <View className="px-4 pt-6 gap-4">
      <AppText accessibilityRole="header" className="text-[22px] font-bold text-default">How are you playing?</AppText>
      <AppText className="text-[14px] leading-5 text-muted">Choose a tournament format.</AppText>
      <Pressable testID="tournament-fixed-partners" accessibilityRole="button" onPress={() => router.push(routes.createTournament())} className="min-h-[112px] justify-center rounded-xl border border-divider bg-surface p-4 active:opacity-70">
        <AppText className="text-[18px] font-bold text-default">Fixed Partners</AppText>
        <AppText className="mt-2 text-[14px] leading-5 text-muted">Stay with your teammate through pools and playoffs.</AppText>
      </Pressable>
      <Pressable testID="tournament-kob" accessibilityRole="button" accessibilityState={{ disabled: !kobEnabled || opening }} disabled={!kobEnabled || opening} onPress={() => { void openKob(); }} className={`min-h-[112px] justify-center rounded-xl border border-divider bg-surface p-4 ${kobEnabled ? 'active:opacity-70' : 'opacity-50'}`}>
        <AppText className="text-[18px] font-bold text-default">KOB</AppText>
        <AppText className="mt-2 text-[14px] leading-5 text-muted">Rotate partners each round. King / Queen of the Beach.</AppText>
        <AppText className="mt-2 text-[12px] font-semibold text-brand-teal">{opening ? 'Opening…' : kob.isLoading || creation.isLoading ? 'Checking availability…' : kobEnabled ? 'Opens in the web app ↗' : 'Currently unavailable'}</AppText>
      </Pressable>
      {error && <AppText accessibilityRole="alert" className="text-[14px] text-danger">{error}</AppText>}
    </View>
  </SafeAreaView>;
}
