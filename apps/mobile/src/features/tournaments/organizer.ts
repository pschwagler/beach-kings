import type { TeamTournament, TeamTournamentFixture } from "@beach-kings/shared";
import { fixtureGames, poolGameProgressLabel, poolsWithPlayoffTies } from "@beach-kings/shared";

const ACTIONS = {
  start: {
    label: "Start tournament",
    detail: "Starts pool play with this roster and schedule. Setup will lock.",
  },
  playoffs: {
    label: "Review playoff bracket",
    detail: "Publishes playoff teams and locks pool scores. Review standings before continuing.",
  },
  complete: {
    label: "Publish final results",
    detail: "Publishes final placements and locks the championship score.",
  },
} as const;

export type OrganizerAction = keyof typeof ACTIONS;

export function organizerActionCopy(action: OrganizerAction) {
  return ACTIONS[action];
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export interface OrganizerProgress {
  summary: string;
  detail?: string;
  action?: OrganizerAction;
  blockers?: readonly string[];
  unfinishedMatchups?: readonly TeamTournamentFixture[];
}

export function organizerProgress(event: TeamTournament): OrganizerProgress {
  switch (event.state) {
    case "READY": {
      const blockers = event.start_blockers ?? [];
      const summary = blockers.length
        ? `${plural(blockers.length, "setup issue")} to resolve`
        : `${plural(event.teams.length, "team")} · ${plural(event.court_names.length, "court")}`;
      return { summary, action: "start", blockers };
    }
    case "POOL_PLAY": {
      const poolMatches = event.fixtures.filter((f) => f.phase === "POOL");
      const settled = poolMatches.filter((f) => f.status !== "SCHEDULED").length;
      const games = poolMatches.flatMap(fixtureGames);
      const unfinishedMatchups = poolMatches.filter((fixture) =>
        fixture.status === "SCHEDULED" &&
        fixtureGames(fixture).some((game) => game.live_score || game.status !== "SCHEDULED"),
      );
      return {
        summary: poolGameProgressLabel(games),
        detail: games.length > poolMatches.length
          ? `${settled} of ${plural(poolMatches.length, "matchup")} complete`
          : undefined,
        unfinishedMatchups,
      };
    }
    case "POOL_REVIEW": {
      const tiedPools = poolsWithPlayoffTies(event).length;
      return tiedPools
        ? { summary: `${plural(tiedPools, "pool")} with unresolved ties` }
        : { summary: "Pool results ready to review", action: "playoffs" };
    }
    case "PLAYOFFS": {
      const final = event.fixtures.find((f) => f.phase === "FINAL");
      if (final) {
        if (final.status !== "SCHEDULED") return { summary: "Final results ready to publish", action: "complete" };
        const live = fixtureGames(final)[0]?.live_score;
        return { summary: live ? "Championship in progress" : "Championship match scheduled" };
      }
      const semifinals = event.fixtures.filter((f) => f.phase === "SEMIFINAL");
      const settled = semifinals.filter((f) => f.status !== "SCHEDULED").length;
      return { summary: `${settled} of ${semifinals.length} semifinal results in` };
    }
    case "COMPLETE":
      return { summary: "Final results published" };
    case "CANCELLED":
      return { summary: "Tournament cancelled" };
  }
}
