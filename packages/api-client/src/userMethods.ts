import type { AxiosInstance } from 'axios';
import { getRead, type ReadRequestOptions } from './readRequest';
import type {
  Player,
  MyStatsPayload,
  MyStatsPartnerMatchups,
  MyStatsMatchupHistory,
  MyStatsRelationship,
  MyStatsSharedHistory,
  MyGamesQueryParams,
  MyGamesResponse,
  UserMeResponse,
  StatusResponse,
  UserUpdateRequest,
} from '@beach-kings/shared';

export interface AvatarUploadResponse {
  readonly profile_picture_url: string;
}

export function normalizeAvatarUploadResponse(value: unknown): AvatarUploadResponse {
  const profilePictureUrl =
    typeof value === 'object' &&
    value != null &&
    'profile_picture_url' in value &&
    typeof value.profile_picture_url === 'string'
      ? value.profile_picture_url.trim()
      : '';
  if (!/^https?:\/\//i.test(profilePictureUrl)) {
    throw new Error('Avatar upload response did not include a valid photo URL.');
  }
  return { profile_picture_url: profilePictureUrl };
}

/** API methods for the User domain. */
export function createUserMethods(api: AxiosInstance) {
  return {

    // -----------------------------------------------------------------------
    // User
    // -----------------------------------------------------------------------

    async getCurrentUserPlayer(options?: ReadRequestOptions) {
      const response = await getRead<Player>(api, '/api/users/me/player', undefined, options);
      return response.data;
    },

    /**
     * Fetch the authenticated player's full stats payload.
     * Powers the My Stats screen.
     */
    async getMyStats(params?: {
      league_id?: number | null;
      days?: number | null;
    }, options?: ReadRequestOptions): Promise<MyStatsPayload> {
      const response = await getRead<MyStatsPayload>(api, '/api/users/me/stats', { params }, options);
      return response.data;
    },

    async getMyStatsPartnerMatchups(partnerId: number, params?: {
      league_id?: number | null;
      days?: number | null;
    }, options?: ReadRequestOptions): Promise<MyStatsPartnerMatchups | null> {
      const response = await getRead<MyStatsPartnerMatchups | null>(
        api, `/api/users/me/stats/partners/${partnerId}`, { params }, options,
      );
      return response.data;
    },

    async getMyStatsPartnerGames(partnerId: number, params: {
      opponent_id: number;
      second_opponent_id?: number | null;
      league_id?: number | null;
      days?: number | null;
      before_date?: string | null;
      before_id?: number;
    }, options?: ReadRequestOptions): Promise<MyStatsMatchupHistory | null> {
      const response = await getRead<MyStatsMatchupHistory | null>(
        api, `/api/users/me/stats/partners/${partnerId}/games`, { params }, options,
      );
      return response.data;
    },

    async getMyStatsSharedHistory(relationship: MyStatsRelationship, playerId: number, params: {
      league_id?: number | null;
      days?: number | null;
      before_date?: string | null;
      before_id?: number;
    }, options?: ReadRequestOptions): Promise<MyStatsSharedHistory | null> {
      const response = await getRead<MyStatsSharedHistory | null>(
        api, `/api/users/me/stats/relationships/${relationship}/${playerId}`, { params }, options,
      );
      return response.data;
    },

    /**
     * Fetch the authenticated player's game history.
     * Powers the My Games screen.
     *
     * Supports optional filtering by league_id, result, and pagination via
     * limit/offset.
     */
    async getMyGames(params?: MyGamesQueryParams, options?: ReadRequestOptions): Promise<MyGamesResponse> {
      const response = await getRead<MyGamesResponse>(api, '/api/users/me/games', {
        params: params ?? {},
      }, options);
      return response.data;
    },

    async updatePlayerProfile(playerData: Partial<Player>) {
      const response = await api.put<Player>('/api/users/me/player', playerData);
      return response.data;
    },

    /**
     * Upload or replace the authenticated player's profile photo.
     *
     * React Native image pickers return a `{ uri, name, type }` object rather
     * than a DOM File. Both shapes are accepted by FormData at runtime.
     */
    async uploadAvatar(
      file: File | Blob | { uri: string; name: string; type: string },
    ): Promise<AvatarUploadResponse> {
      const form = new FormData();
      form.append('file', file as unknown as Blob);
      const response = await api.post<{ profile_picture_url: string }>(
        '/api/users/me/avatar',
        form,
        { headers: { 'Content-Type': undefined } },
      );
      return normalizeAvatarUploadResponse(response.data);
    },

    async deleteAvatar(): Promise<{ message: string }> {
      const response = await api.delete<{ message: string }>(
        '/api/users/me/avatar',
      );
      return response.data;
    },

    async updateUserProfile(userData: UserUpdateRequest): Promise<UserMeResponse> {
      const response = await api.put<UserMeResponse>('/api/users/me', userData);
      return response.data;
    },

    /**
     * Schedule the authenticated user's account for deletion after a 30-day
     * grace period. The user can cancel by calling `cancelAccountDeletion()`.
     *
     * Maps to POST /api/users/me/delete.
     */
    async scheduleAccountDeletion(): Promise<StatusResponse> {
      const response = await api.post<StatusResponse>('/api/users/me/delete');
      return response.data;
    },

    /** Permanently delete and anonymize the authenticated account now. */
    async deleteAccountNow(): Promise<StatusResponse> {
      const response = await api.delete<StatusResponse>('/api/users/me');
      return response.data;
    },

    /**
     * Cancel a pending account deletion while still within the 30-day grace
     * period.
     *
     * Maps to POST /api/users/me/cancel-deletion.
     */
    async cancelAccountDeletion(): Promise<StatusResponse> {
      const response = await api.post<StatusResponse>('/api/users/me/cancel-deletion');
      return response.data;
    },
  };
}
