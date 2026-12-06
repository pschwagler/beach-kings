import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import SharedStatsScreen from '@/components/screens/Games/SharedStatsScreen';
import { matchupRouteInteger } from '@/components/screens/Games/partnerMatchupParams';

export default function SharedStatsRoute(): React.ReactNode {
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
      days={matchupRouteInteger(params.days)}
      leagueId={matchupRouteInteger(params.leagueId)}
    />
  );
}
