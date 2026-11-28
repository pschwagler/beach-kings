import React from 'react';
import TournamentFeatureGate from '@/components/screens/Tournaments/TournamentFeatureGate';
import TeamTournamentListScreen from '@/components/screens/Tournaments/TeamTournamentListScreen';

export default function FixedPartnerTournamentsRoute() {
  return <TournamentFeatureGate><TeamTournamentListScreen /></TournamentFeatureGate>;
}
