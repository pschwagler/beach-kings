import type { QueryClient } from '@tanstack/react-query';
import type { TeamTournament } from '@beach-kings/shared';
import { acceptTournamentSnapshot } from '@beach-kings/shared';
import { tournamentKeys } from './keys';

/** Delayed HTTP responses must not overwrite a newer live or refetched score. */
export function newerTournament(current: TeamTournament | undefined, incoming: TeamTournament): TeamTournament {
  if (!current) return incoming;
  return acceptTournamentSnapshot(current, incoming) ? incoming : current;
}

export function cacheTournament(queryClient: QueryClient, userId: number, event: TeamTournament): void {
  queryClient.setQueryData<TeamTournament>(tournamentKeys.detail(userId, event.id), (current) => newerTournament(current, event));
}
