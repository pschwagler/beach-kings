import type { AxiosInstance } from 'axios';
import type {
  TeamTournament,
  TeamTournamentCreateInput,
  TeamTournamentScoreInput,
  TournamentPreview,
  TournamentTieResolutionInput,
  TournamentPreviewInput,
  TournamentLiveClaimInput,
  TournamentLiveClaimResult,
  TournamentLiveWriteInput,
} from '@beach-kings/shared';

/** Fixed-partner tournament endpoints; KOB keeps its own contract. */
export function createTournamentMethods(api: AxiosInstance) {
  return {
    async previewTeamTournament(input: TournamentPreviewInput): Promise<TournamentPreview> {
      const { data } = await api.post<TournamentPreview>('/api/tournaments/preview', input);
      return data;
    },
    async updateTeamTournamentNotes(id: number, input: { arrival_notes: string | null }): Promise<TeamTournament> {
      const { data } = await api.patch<TeamTournament>(`/api/tournaments/${id}/notes`, input);
      return data;
    },
    async seedTeamTournament(id: number, input: { team_ids: readonly number[] }): Promise<TeamTournament> {
      const { data } = await api.put<TeamTournament>(`/api/tournaments/${id}/seeds`, input);
      return data;
    },
    async assignTeamTournamentReferee(id: number, fixtureId: number, input: { referee_team_id: number }): Promise<TeamTournament> {
      const { data } = await api.put<TeamTournament>(`/api/tournaments/${id}/fixtures/${fixtureId}/referee`, input);
      return data;
    },
    async claimTeamTournamentLive(id: number, fixtureId: number, input: TournamentLiveClaimInput): Promise<TournamentLiveClaimResult> {
      const { data } = await api.post<TournamentLiveClaimResult>(`/api/tournaments/${id}/fixtures/${fixtureId}/live/claim`, input);
      return data;
    },
    async takeoverTeamTournamentLive(id: number, fixtureId: number, input: TournamentLiveClaimInput): Promise<TournamentLiveClaimResult> {
      const { data } = await api.post<TournamentLiveClaimResult>(`/api/tournaments/${id}/fixtures/${fixtureId}/live/takeover`, input);
      return data;
    },
    async releaseTeamTournamentLive(id: number, fixtureId: number, input: TournamentLiveWriteInput): Promise<TeamTournament> {
      const { data } = await api.post<TeamTournament>(`/api/tournaments/${id}/fixtures/${fixtureId}/live/release`, input);
      return data;
    },
    async updateTeamTournamentLive(id: number, fixtureId: number, input: TournamentLiveWriteInput): Promise<TeamTournament> {
      const { data } = await api.post<TeamTournament>(`/api/tournaments/${id}/fixtures/${fixtureId}/live/points`, input);
      return data;
    },
    async finishTeamTournamentLive(id: number, fixtureId: number, input: TournamentLiveWriteInput): Promise<TeamTournament> {
      const { data } = await api.post<TeamTournament>(`/api/tournaments/${id}/fixtures/${fixtureId}/live/finish`, input);
      return data;
    },
    async getMyTeamTournaments(): Promise<TeamTournament[]> {
      const response = await api.get<TeamTournament[]>('/api/tournaments/mine');
      return response.data;
    },
    async getTeamTournament(id: number): Promise<TeamTournament> {
      const response = await api.get<TeamTournament>(`/api/tournaments/${id}`);
      return response.data;
    },
    async createTeamTournament(input: TeamTournamentCreateInput): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>('/api/tournaments', input);
      return response.data;
    },
    async startTeamTournament(id: number): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(`/api/tournaments/${id}/start`);
      return response.data;
    },
    async updateTeamTournament(id: number, input: TeamTournamentCreateInput): Promise<TeamTournament> {
      const response = await api.put<TeamTournament>(`/api/tournaments/${id}`, input);
      return response.data;
    },
    async cancelTeamTournament(id: number): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(`/api/tournaments/${id}/cancel`);
      return response.data;
    },
    async scoreTeamTournamentFixture(
      id: number,
      fixtureId: number,
      input: TeamTournamentScoreInput,
    ): Promise<TeamTournament> {
      const response = await api.put<TeamTournament>(
        `/api/tournaments/${id}/fixtures/${fixtureId}/score`, input,
      );
      return response.data;
    },
    async forfeitTeamTournamentFixture(
      id: number,
      fixtureId: number,
      winnerTeamId: number,
      reason: string,
    ): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(
        `/api/tournaments/${id}/fixtures/${fixtureId}/forfeit`,
        { winner_team_id: winnerTeamId, reason },
      );
      return response.data;
    },
    async advanceTeamTournament(id: number, matchups?: readonly (readonly number[])[]): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(`/api/tournaments/${id}/advance`, matchups ? { expected_matchups: matchups } : undefined);
      return response.data;
    },
    async resolveTeamTournamentTie(id: number, pool: number, input: TournamentTieResolutionInput): Promise<TeamTournament> {
      const { data } = await api.post<TeamTournament>(`/api/tournaments/${id}/pools/${pool}/resolve-tie`, input);
      return data;
    },
    async drawTeamTournamentPoolTie(id: number, pool: number): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(`/api/tournaments/${id}/pools/${pool}/draw`);
      return response.data;
    },
    async completeTeamTournament(id: number): Promise<TeamTournament> {
      const response = await api.post<TeamTournament>(`/api/tournaments/${id}/complete`);
      return response.data;
    },
  };
}
