import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { leagueKeys } from './keys';

const LEAGUE_GAMES_PAGE_SIZE = 500;

export const leagueQueries = {
  picture: (userId: number, leagueId: number | string, enabled = true) => queryOptions({
    queryKey: leagueKeys.picture(userId, leagueId),
    queryFn: ({ signal }) => api.getLeaguePicture(Number(leagueId), { signal }),
    enabled: enabled && userId > 0 && Number(leagueId) > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  }),
  pictureThumbnails: (userId: number, ids: readonly number[]) => queryOptions({
    queryKey: leagueKeys.pictureThumbnails(userId, ids),
    queryFn: ({ signal }) => api.getLeaguePictureThumbnails(ids, { signal }),
    enabled: userId > 0 && ids.length > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  }),
  receivedInvites: (userId: number, enabled = true) => queryOptions({
    queryKey: leagueKeys.receivedInvites(userId),
    queryFn: () => api.getReceivedLeagueInvites(),
    enabled: enabled && userId > 0,
    staleTime: 15_000,
  }),
  detail: (userId: number, leagueId: number | string, enabled = true) =>
    queryOptions({
      queryKey: leagueKeys.detail(userId, leagueId),
      queryFn: () => api.getLeague(Number(leagueId)),
      enabled: enabled && userId > 0 && Number(leagueId) > 0,
      staleTime: 30_000,
    }),

  seasons: (userId: number, leagueId: number | string) =>
    queryOptions({
      queryKey: leagueKeys.seasons(userId, leagueId),
      queryFn: () => api.getLeagueSeasons(Number(leagueId)),
      enabled: userId > 0 && Number(leagueId) > 0,
    }),

  sessions: (userId: number, leagueId: number | string, enabled = true) =>
    queryOptions({
      queryKey: leagueKeys.sessions(userId, leagueId),
      queryFn: () => api.getLeagueSessions(Number(leagueId)),
      enabled: enabled && userId > 0,
      staleTime: 30_000,
    }),

  allGames: (userId: number, leagueId: number | string, enabled = true) =>
    infiniteQueryOptions({
      queryKey: leagueKeys.allGames(userId, leagueId),
      queryFn: ({ pageParam }) =>
        api.getLeagueGames(Number(leagueId), {
          limit: LEAGUE_GAMES_PAGE_SIZE,
          offset: pageParam,
        }),
      initialPageParam: 0,
      getNextPageParam: (lastPage, pages) => {
        const loadedCount = pages.reduce(
          (total, page) => total + page.games.length,
          0,
        );
        return lastPage.games.length > 0 && loadedCount < lastPage.total
          ? loadedCount
          : undefined;
      },
      enabled: enabled && userId > 0,
      staleTime: 30_000,
    }),
};
