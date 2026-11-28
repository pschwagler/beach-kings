import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import PartnerMatchupsScreen from '@/components/screens/Games/PartnerMatchupsScreen';
import { matchupRouteInteger } from '@/components/screens/Games/partnerMatchupParams';

export default function PartnerMatchupsRoute(): React.ReactNode {
  const { id, days, leagueId } = useLocalSearchParams<{ id: string; days?: string; leagueId?: string }>();
  return (
    <PartnerMatchupsScreen
      partnerId={matchupRouteInteger(id) ?? 0}
      days={matchupRouteInteger(days)}
      leagueId={matchupRouteInteger(leagueId)}
    />
  );
}
