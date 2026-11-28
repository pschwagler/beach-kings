"""Game storage and fixture summaries for one scheduled pairing."""

from backend.database.models import TeamTournamentGame


def scheduled_games(count: int) -> list[TeamTournamentGame]:
    return [
        TeamTournamentGame(game_number=number, status="SCHEDULED")
        for number in range(1, count + 1)
    ]


def find_game(fixture, game_number: int) -> TeamTournamentGame:
    game = next((game for game in fixture.games if game.game_number == game_number), None)
    if game is None:
        raise LookupError("Game not found in this match.")
    return game


def sync_fixture(fixture) -> None:
    """Maintain existing fixture fields as a compatibility projection."""
    first = fixture.games[0]
    fixture.live_score = first.live_score
    fixture.team1_score = first.team1_score
    fixture.team2_score = first.team2_score
    fixture.result_match_id = first.result_match_id
    if any(game.status == "SCHEDULED" for game in fixture.games):
        fixture.status = "SCHEDULED"
        fixture.winner_team_id = None
        return
    fixture.status = (
        "FORFEIT" if any(game.status == "FORFEIT" for game in fixture.games) else "PLAYED"
    )
    winners = {game.winner_team_id for game in fixture.games}
    fixture.winner_team_id = first.winner_team_id if len(winners) == 1 else None
