import { queryOptions } from '@tanstack/react-query';
import type { TeamTournament, TournamentPreview, TournamentPreviewInput } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { tournamentKeys } from './keys';
import { newerTournament } from './cache';

export const tournamentQueries = {
  preview: (userId: number, input: TournamentPreviewInput) => queryOptions({
    queryKey: tournamentKeys.preview(userId, input),
    queryFn: (): Promise<TournamentPreview> => api.previewTeamTournament(input),
    enabled: userId > 0 && input.team_count >= 4 && input.team_count <= 10 && input.court_count >= 1,
    staleTime: 60_000,
  }),
  mine: (userId: number) => queryOptions({
    queryKey: tournamentKeys.mine(userId),
    queryFn: (): Promise<TeamTournament[]> => api.getMyTeamTournaments(),
    enabled: userId > 0,
    staleTime: 15_000,
    refetchOnWindowFocus: 'always',
  }),
  detail: (userId: number, id: number) => queryOptions({
    queryKey: tournamentKeys.detail(userId, id),
    structuralSharing: (previous, incoming) => newerTournament(previous as TeamTournament | undefined, incoming as TeamTournament),
    queryFn: (): Promise<TeamTournament> => api.getTeamTournament(id),
    enabled: id > 0,
    staleTime: 5_000,
    refetchInterval: (query) =>
      query.state.data?.state === 'COMPLETE' || query.state.data?.state === 'CANCELLED' ? false : 20_000,
  }),
} as const;
