import { privateKeys, publicKeys } from '@/infrastructure/query/keys';
import type { TournamentPreviewInput } from '@beach-kings/shared';

/** Detail is private-keyed because viewer capabilities differ by account. */
export const tournamentKeys = {
  root: (userId: number) => [...privateKeys.user(userId), 'team-tournaments'] as const,
  mine: (userId: number) => [...tournamentKeys.root(userId), 'mine'] as const,
  preview: (userId: number, input: TournamentPreviewInput) => [...tournamentKeys.root(userId), 'preview', input] as const,
  detail: (userId: number, id: number) => userId > 0
    ? [...tournamentKeys.root(userId), 'detail', id] as const
    : [...publicKeys.root, 'team-tournament', id] as const,
} as const;
