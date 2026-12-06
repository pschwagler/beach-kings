import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import SharedStatsScreen from '@/components/screens/Games/SharedStatsScreen';
import { matchupRouteDays, matchupRouteInteger } from '@/features/stats/routeScope';

export default function SharedStatsRoute(): React.ReactNode {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string;
    relationship?: string;
    days?: string;
    leagueId?: string;
  }>();
  const relationship = params.relationship === 'partner' || params.relationship === 'opponent'
    ? params.relationship : null;

  return (
    <SharedStatsScreen
      playerId={matchupRouteInteger(params.id) ?? 0}
      relationship={relationship}
      days={matchupRouteDays(params.days)}
      leagueId={matchupRouteInteger(params.leagueId)}
      onDaysChange={(days) => router.setParams({ days: days == null ? undefined : String(days) })}
    />
  );
}
