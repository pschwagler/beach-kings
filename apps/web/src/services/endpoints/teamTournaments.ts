import type { TeamTournament } from '@beach-kings/shared';
import api from '../api-client';

/** Shared links expose results only; writes remain in the tournament app. */
export async function getPublicTeamTournament(id: number, signal?: AbortSignal): Promise<TeamTournament> {
  const { data } = await api.get<TeamTournament>(`/api/tournaments/${id}`, { signal });
  return data;
}
