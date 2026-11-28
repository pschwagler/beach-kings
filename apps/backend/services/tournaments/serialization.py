"""Public tournament snapshots, with private live-control state explicitly excluded."""

from datetime import timedelta

from backend.database.models import Player, TeamTournament, TeamTournamentTeam
from backend.services.players.player_lifecycle import historical_id, historical_name
from backend.services.tournaments import planning
from backend.services.tournaments.ranking import rankings_for_event


def serialize_tournament(event: TeamTournament, viewer_player_id: int | None = None) -> dict:
    teams = sorted(event.teams, key=lambda team: team.seed)
    team_by_id = {team.id: team for team in teams}
    players_by_id = {
        player.id: player for team in teams for player in (team.player1, team.player2)
    }
    players_by_id[event.director.id] = event.director
    rankings = rankings_for_event(event)
    completion = next((action for action in event.actions if action.action == "COMPLETED"), None)
    return {
        "id": event.id,
        "updated_at": event.updated_at.isoformat(),
        "name": event.name,
        "state": event.state,
        "stats_jobs": {
            "global_job_id": completion.details.get("global_job_id"),
            "league_job_id": None,
        }
        if completion is not None
        else None,
        "starts_at": event.starts_at.isoformat(),
        "expected_ends_at": event.expected_ends_at.isoformat(),
        "location_name": event.location_name,
        "court_id": event.court_id,
        "address": event.address,
        "latitude": event.latitude,
        "longitude": event.longitude,
        "arrival_notes": event.arrival_notes,
        "court_names": event.court_names,
        "pool_score_target": event.pool_score_target,
        "pool_score_cap": event.pool_score_cap,
        "slot_minutes": event.slot_minutes,
        "stage_formats": planning.event_formats(event),
        "team_refereeing_enabled": event.team_refereeing_enabled,
        "start_blockers": planning.start_blockers(planning.event_formats(event), len(event.teams)),
        "director_player_id": historical_id(event.director_player_id, event.director.deleted_at),
        "director": _player_summary(event.director),
        "viewer_is_director": viewer_player_id == event.director_player_id,
        "viewer_team_id": next(
            (team.id for team in teams if viewer_player_id in (team.player1_id, team.player2_id)),
            None,
        ),
        "teams": [
            {
                "id": team.id,
                "seed": team.seed,
                "pool_number": team.pool_number,
                "placement": team.placement,
                "players": [_player_summary(player) for player in (team.player1, team.player2)],
            }
            for team in teams
        ],
        "fixtures": [
            {
                "id": fixture.id,
                "phase": fixture.phase,
                "pool_number": fixture.pool_number,
                "round_number": fixture.round_number,
                "wave_number": fixture.wave_number,
                "court_number": fixture.court_number,
                "court_name": event.court_names[fixture.court_number - 1],
                "scheduled_at": planning.scheduled_at(event, fixture).isoformat(),
                "scheduled_end_at": (
                    planning.scheduled_at(event, fixture)
                    + timedelta(minutes=planning.fixture_minutes(event, fixture))
                ).isoformat(),
                "scoring_rules": planning.stage_rule(event, fixture.phase, fixture.pool_number),
                "referee_team_id": fixture.referee_team_id,
                "referee_label": _team_label(team_by_id.get(fixture.referee_team_id)),
                "live_score": public_live_score(fixture.live_score, players_by_id),
                "games": [
                    _game_summary(
                        game,
                        planning.stage_rule(event, fixture.phase, fixture.pool_number),
                        players_by_id,
                    )
                    for game in fixture.games
                ],
                "team1_id": fixture.team1_id,
                "team2_id": fixture.team2_id,
                "team1_label": _team_label(team_by_id.get(fixture.team1_id)),
                "team2_label": _team_label(team_by_id.get(fixture.team2_id)),
                "status": fixture.status,
                "team1_score": fixture.team1_score,
                "team2_score": fixture.team2_score,
                "winner_team_id": fixture.winner_team_id,
                "result_match_id": fixture.result_match_id,
                "resolution_note": fixture.resolution_note,
            }
            for fixture in sorted(
                event.fixtures, key=lambda row: (row.wave_number, row.court_number)
            )
        ],
        "standings": {
            str(pool): [
                {
                    "team_id": row.team_id,
                    "played": row.played,
                    "wins": row.wins,
                    "losses": row.losses,
                    "points_for": row.points_for,
                    "points_against": row.points_against,
                    "point_difference": row.point_difference,
                }
                for row in ranking.standings
            ]
            for pool, ranking in rankings.items()
        },
        "pool_complete": {str(pool): ranking.complete for pool, ranking in rankings.items()},
        "standing_ties": {
            str(pool): r.standing_ties for pool, r in rankings.items() if r.standing_ties
        },
        "unresolved_pool_ties": {
            str(pool): r.unresolved for pool, r in rankings.items() if r.unresolved
        },
        "playoff_ties": {
            str(pool): r.playoff_ties for pool, r in rankings.items() if r.playoff_ties
        },
        "tie_resolutions": {
            str(pool): r.resolutions for pool, r in rankings.items() if r.resolutions
        },
        "pool_tiebreaks": event.pool_tiebreaks or {},
    }


def _game_summary(game, rule, players_by_id):
    return {
        "game_number": game.game_number,
        "status": game.status,
        "scoring_rules": planning.game_rule(rule, game.game_number),
        "team1_score": game.team1_score,
        "team2_score": game.team2_score,
        "winner_team_id": game.winner_team_id,
        "result_match_id": game.result_match_id,
        "live_score": public_live_score(game.live_score, players_by_id),
        **_scorer_summary(players_by_id.get(game.scorer_player_id)),
    }


def public_live_score(live, players_by_id):
    if not live:
        return None
    return {
        key: live.get(key)
        for key in ("team1_score", "team2_score", "revision", "generation", "updated_at", "active")
    } | _scorer_summary(players_by_id.get(live.get("scorer_player_id")))


def _scorer_summary(scorer):
    return {
        "scorer_player_id": historical_id(scorer.id, scorer.deleted_at) if scorer else None,
        "scorer_name": historical_name(scorer.full_name, scorer.deleted_at) if scorer else None,
    }


def _team_label(team: TeamTournamentTeam | None) -> str | None:
    if team is None:
        return None
    return f"{historical_name(team.player1.full_name, team.player1.deleted_at)} / {historical_name(team.player2.full_name, team.player2.deleted_at)}"


def _player_summary(player: Player) -> dict:
    return {
        "id": historical_id(player.id, player.deleted_at),
        "name": historical_name(player.full_name, player.deleted_at),
        "avatar": None
        if player.deleted_at is not None
        else player.profile_picture_url or player.avatar,
    }
