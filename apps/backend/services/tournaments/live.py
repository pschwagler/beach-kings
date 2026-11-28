"""Device-scoped provisional scoring, fenced by control generation and score revision."""

import hashlib
import json
import secrets

from backend.services.tournaments import games, service
from backend.utils.datetime_utils import utcnow


def _hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def _require_eligible(event, fixture, actor_id):
    if actor_id not in service.eligible_scorers(event, fixture):
        raise PermissionError(
            "Only the match players, assigned referees or organizer can keep score."
        )


async def _load(db, tournament_id, fixture_id, actor_id):
    event = await service.load_tournament(db, tournament_id, lock=True)
    fixture = await service._fixture_for_update(db, tournament_id, fixture_id)
    _require_eligible(event, fixture, actor_id)
    return event, fixture


async def claim(
    db,
    tournament_id,
    fixture_id,
    actor_id,
    device_id,
    *,
    takeover=False,
    game_number=1,
    expected_score_version: tuple[int, int] | None = None,
):
    event, fixture = await _load(db, tournament_id, fixture_id, actor_id)
    service._check_current_phase(event, fixture)
    game = games.find_game(fixture, game_number)
    if game.status != "SCHEDULED":
        raise service.TournamentConflict("This game already has a result.")
    old = game.live_score or {}
    current_version = (old.get("generation", 0), old.get("revision", 0))
    if expected_score_version is not None and current_version != expected_score_version:
        raise service.TournamentConflict(
            "The synced score changed. Review it before applying your local score."
        )
    if old.get("active") and not takeover:
        raise service.TournamentConflict(
            "Someone is keeping score. Confirm takeover to continue on this device."
        )
    token = secrets.token_urlsafe(32)
    generation = current_version[0] + 1
    revision = current_version[1] + 1
    game.live_score = {
        "team1_score": old.get("team1_score", 0),
        "team2_score": old.get("team2_score", 0),
        "revision": revision,
        "generation": generation,
        "active": True,
        "scorer_player_id": actor_id,
        "device_hash": _hash(device_id),
        "controller_hash": _hash(token),
        "updated_at": utcnow().isoformat(),
    }
    games.sync_fixture(fixture)
    service._record(
        event,
        actor_id,
        "SCOREKEEPER_TAKEOVER" if takeover else "SCOREKEEPER_CLAIMED",
        fixture_id=fixture_id,
        game_number=game_number,
    )
    await db.commit()
    event = await service.load_tournament(db, tournament_id)
    return {
        "tournament": service.serialize_tournament(event, actor_id),
        "controller_token": token,
        "generation": generation,
        "revision": revision,
    }


async def write(db, tournament_id, fixture_id, actor_id, payload, operation):
    event, fixture = await _load(db, tournament_id, fixture_id, actor_id)
    game = games.find_game(fixture, payload.game_number)
    state = game.live_score or {}
    # The game already scopes retries. Preserve hashes for pre-migration Game 1 commands.
    signature = _hash(
        json.dumps(
            {
                "actor": actor_id,
                "operation": operation,
                **payload.model_dump(exclude={"game_number"}),
            },
            sort_keys=True,
        )
    )
    if state.get("last_command") == signature:
        return event
    service._check_current_phase(event, fixture)
    if game.status != "SCHEDULED":
        raise service.TournamentConflict(
            "This match already has a result; the local draft cannot be restored."
        )
    if (
        not state.get("active")
        or state.get("scorer_player_id") != actor_id
        or state.get("generation") != payload.generation
        or not secrets.compare_digest(
            state.get("controller_hash") or "", _hash(payload.controller_token)
        )
    ):
        raise service.TournamentConflict(
            "Scorekeeping has changed devices. Review the synced score before taking over."
        )
    if state.get("revision") != payload.revision:
        raise service.TournamentConflict(
            "The synced score changed. Review it before applying your local score."
        )
    if operation in ("points", "finish") and (
        payload.team1_score is None or payload.team2_score is None
    ):
        raise ValueError("Provide both scores.")
    updated = {
        **state,
        "revision": state["revision"] + 1,
        "updated_at": utcnow().isoformat(),
        "last_command": signature,
    }
    if operation != "release":
        updated.update(team1_score=payload.team1_score, team2_score=payload.team2_score)
    else:
        updated.update(active=False, controller_hash=None, generation=state["generation"] + 1)
    game.live_score = updated
    games.sync_fixture(fixture)
    service._touch(event)
    if operation == "finish":
        # The canonical writer shares this transaction/lock and owns volleyball validation,
        # history, retry safety and stage completion. Never save through pickup Match CRUD.
        await db.flush()
        return await service.score_fixture(
            db,
            tournament_id,
            fixture_id,
            actor_id,
            payload.team1_score,
            payload.team2_score,
            game_number=payload.game_number,
            _live_control=True,
        )
    await db.commit()
    return await service.load_tournament(db, tournament_id)
