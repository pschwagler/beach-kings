import React from 'react';
import TeamTournamentListScreen from '@/components/screens/Tournaments/TeamTournamentListScreen';
import TournamentFeatureGate from '@/components/screens/Tournaments/TournamentFeatureGate';

export default function TournamentsRoute(): React.ReactNode {
  return <TournamentFeatureGate><TeamTournamentListScreen /></TournamentFeatureGate>;
}
