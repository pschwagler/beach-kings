import React from 'react';
import TeamTournamentCreateScreen from '@/components/screens/Tournaments/TeamTournamentCreateScreen';
import TournamentFeatureGate from '@/components/screens/Tournaments/TournamentFeatureGate';

export default function TournamentCreateRoute(): React.ReactNode {
  return <TournamentFeatureGate><TeamTournamentCreateScreen /></TournamentFeatureGate>;
}
