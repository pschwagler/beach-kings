"""The entrypoint uses database state only to decide when to apply the catalog."""

from importlib import import_module
from io import StringIO
from unittest.mock import AsyncMock, MagicMock

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations

from backend.scripts import bootstrap_db


@pytest.mark.asyncio
@pytest.mark.parametrize(("table_count", "expected"), [(0, "fresh"), (42, "existing")])
async def test_detects_database_state_without_writing(monkeypatch, table_count, expected):
    engine = MagicMock()
    engine.dispose = AsyncMock()
    connection = engine.connect.return_value.__aenter__.return_value
    result = MagicMock()
    result.scalar_one.return_value = table_count
    connection.execute = AsyncMock(return_value=result)
    monkeypatch.setattr(bootstrap_db, "engine", engine)

    assert await bootstrap_db._detect_state() == expected

    connection.execute.assert_awaited_once()
    assert str(connection.execute.await_args.args[0]).lstrip().startswith("SELECT")
    engine.begin.assert_not_called()
    engine.dispose.assert_awaited_once()


def test_initial_revision_leaves_later_tables_to_their_migrations():
    baseline = import_module("backend.alembic.versions.001_initial_schema")
    output = StringIO()
    migration = MigrationContext.configure(
        dialect_name="postgresql", opts={"as_sql": True, "output_buffer": output}
    )
    with Operations.context(migration):
        baseline.upgrade()

    sql = output.getvalue()
    assert "CREATE TABLE users" in sql
    assert "CREATE TABLE locations" in sql
    assert "CREATE TABLE league_requests" in sql
    assert "CREATE TABLE device_tokens" not in sql
    assert "CREATE TABLE feature_flags" not in sql


@pytest.mark.asyncio
async def test_disposes_engine_after_connection_failure(monkeypatch):
    engine = MagicMock()
    engine.connect.side_effect = RuntimeError("connection refused")
    engine.dispose = AsyncMock()
    monkeypatch.setattr(bootstrap_db, "engine", engine)

    with pytest.raises(RuntimeError, match="connection refused"):
        await bootstrap_db._detect_state()

    engine.dispose.assert_awaited_once()
