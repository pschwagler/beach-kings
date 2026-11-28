import type { TeamTournament, TournamentLiveScore } from '../types/teamTournament';

function isOlderLiveScore(before?: TournamentLiveScore | null, after?: TournamentLiveScore | null) {
  return Boolean(before && after && (before.generation > after.generation
    || (before.generation === after.generation && before.revision > after.revision)));
}

/** Reject delayed snapshots without mixing public and account-specific data. */
export function acceptTournamentSnapshot(
  current: TeamTournament | null | undefined,
  incoming: TeamTournament,
): boolean {
  if (!current) return true;
  if (current.updated_at && incoming.updated_at && current.updated_at > incoming.updated_at) return false;
  return !incoming.fixtures.some((fixture) => {
    const previous = current.fixtures.find((item) => item.id === fixture.id);
    if (!previous) return false;
    if (previous.status !== 'SCHEDULED' && fixture.status === 'SCHEDULED') return true;
    if (isOlderLiveScore(previous.live_score, fixture.live_score)) return true;
    return fixture.games?.some((game) => {
      const before = previous.games?.find((item) => item.game_number === game.game_number);
      return Boolean(before && (
        (before.status !== 'SCHEDULED' && game.status === 'SCHEDULED')
        || isOlderLiveScore(before.live_score, game.live_score)
      ));
    });
  });
}
