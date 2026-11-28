import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import PartnerMatchupGamesScreen from '@/components/screens/Games/PartnerMatchupGamesScreen';
import { matchupRouteInteger } from '@/components/screens/Games/partnerMatchupParams';

export default function PartnerMatchupGamesRoute(): React.ReactNode {
  const params = useLocalSearchParams<{
    id: string;
    days?: string;
    leagueId?: string;
    opponentId?: string;
    secondOpponentId?: string;
  }>();
  const opponentId = matchupRouteInteger(params.opponentId, 0);
  const secondId = matchupRouteInteger(params.secondOpponentId, 0);
  const validOpponent = opponentId != null && (params.secondOpponentId == null || secondId != null);
  const opponent = validOpponent ? {
    opponent_id: secondId == null ? opponentId : Math.min(opponentId, secondId),
    second_opponent_id: secondId == null ? null : Math.max(opponentId, secondId),
  } : null;

  return (
    <PartnerMatchupGamesScreen
      partnerId={matchupRouteInteger(params.id) ?? 0}
      days={matchupRouteInteger(params.days)}
      leagueId={matchupRouteInteger(params.leagueId)}
      opponent={opponent}
    />
  );
}
