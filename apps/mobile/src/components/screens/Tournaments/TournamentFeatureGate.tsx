import React from 'react';
import ComingSoon from '@/components/screens/ComingSoon';
import { useFeatureFlag } from '@/features/feature-flags/queries';

export default function TournamentFeatureGate({ children }: { children: React.ReactNode }) {
  const flag = useFeatureFlag('tournaments');
  if (!flag.enabled) return <ComingSoon title="Tournaments" description={flag.isLoading ? 'Checking availability…' : 'Tournaments are currently unavailable for your account.'} />;
  return <>{children}</>;
}
