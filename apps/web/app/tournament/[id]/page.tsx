import TournamentPublicScreen from '../../../src/components/tournaments/TournamentPublicScreen';
import FeatureGate from '../../../src/components/ui/FeatureGate';

export const metadata = {
  title: 'Tournament schedule and results',
  description: 'Follow a Beach League tournament schedule, pool results, championship bracket and final placements.',
  robots: { index: false, follow: false },
};

export default async function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FeatureGate flags={['tournaments']}><TournamentPublicScreen id={Number(id)} /></FeatureGate>;
}
