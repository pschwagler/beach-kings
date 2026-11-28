import React from 'react';
import TeamTournamentDetailScreen from '@/components/screens/Tournaments/TeamTournamentDetailScreen';
import TournamentFeatureGate from '@/components/screens/Tournaments/TournamentFeatureGate';

export default function TournamentDetailRoute(): React.ReactNode {
  return <TournamentFeatureGate><TeamTournamentDetailScreen /></TournamentFeatureGate>;
}
