import { tournamentFormatLabel } from "@beach-kings/shared";
import type {
  TournamentStageFormat,
  TournamentStageFormats,
} from "@beach-kings/shared";

export const DEFAULT_TOURNAMENT_FORMATS: TournamentStageFormats = {
  pool: { kind: "single_set", targets: [21], win_by: 2, cap: null },
  pool_by_size: {
    "5": { kind: "single_set", targets: [28], win_by: 2, cap: null },
  },
  playoff: { kind: "single_set", targets: [21], win_by: 2, cap: null },
};

export function poolSizes(teamCount: number): number[] {
  return teamCount < 4
    ? [4, 5]
    : teamCount <= 5
      ? [teamCount]
      : [...new Set([Math.ceil(teamCount / 2), Math.floor(teamCount / 2)])];
}

/** Name the actual snake-seeded pools affected by a shared scoring rule. */
export function poolScoringLabel(teamCount: number, size: number): string {
  if (teamCount < 4) return `${size}-team pool defaults`;
  if (teamCount <= 5) return `Pool A · ${size} teams`;
  const a = Array.from({ length: teamCount }, (_, index) => index)
    .filter((index) => index % 4 === 0 || index % 4 === 3).length;
  const pools = [a, teamCount - a]
    .flatMap((count, index) => count === size ? [index === 0 ? "A" : "B"] : []);
  return pools.length > 1
    ? `Pools ${pools.join(" & ")} · ${size} teams each`
    : `Pool ${pools[0]} · ${size} teams`;
}

export function poolFormat(
  formats: TournamentStageFormats,
  size: number,
): TournamentStageFormat {
  return formats.pool_by_size?.[String(size)] ?? formats.pool;
}

export function formatSummary(rule: TournamentStageFormat): string {
  return `${tournamentFormatLabel(rule)} · win by 2 · ${rule.cap == null ? "no cap" : `cap ${rule.cap}`}`;
}
