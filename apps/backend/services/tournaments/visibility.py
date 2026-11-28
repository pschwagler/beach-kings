"""Query scopes for backing sessions and their canonical match results."""

from sqlalchemy import select

from backend.database.models import TeamTournament


def tournament_for_session(session_id):
    return select(TeamTournament.id).where(TeamTournament.session_id == session_id)
