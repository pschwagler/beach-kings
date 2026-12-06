import { Redirect } from 'expo-router';
import { routes } from '@/lib/navigation';

export default function NewTournamentRoute() {
  return <Redirect href={routes.createTournament()} />;
}
