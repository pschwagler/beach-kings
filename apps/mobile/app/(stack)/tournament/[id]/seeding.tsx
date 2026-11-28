import React from 'react';
import TournamentSeedingScreen from '@/components/screens/Tournaments/TournamentSeedingScreen';
import TournamentFeatureGate from '@/components/screens/Tournaments/TournamentFeatureGate';

export default function TournamentSeedingRoute(): React.ReactNode {
  return <TournamentFeatureGate><TournamentSeedingScreen /></TournamentFeatureGate>;
}
