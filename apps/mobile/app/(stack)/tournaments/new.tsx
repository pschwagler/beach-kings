import React from "react";
import TournamentFeatureGate from "@/components/screens/Tournaments/TournamentFeatureGate";
import TournamentHubScreen from "@/components/screens/Tournaments/TournamentHubScreen";
export default function NewTournamentRoute() {
  return (
    <TournamentFeatureGate>
      <TournamentHubScreen />
    </TournamentFeatureGate>
  );
}
