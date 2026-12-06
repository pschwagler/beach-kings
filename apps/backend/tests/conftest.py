"""
Shared pytest configuration for backend tests.

Uses PostgreSQL for consistency with production environment.

SAFETY: This module REFUSES to run against any database whose name does not
contain the substring "test".  This prevents accidental truncation / drop of
the development or production database when environment variables are missing
or misconfigured.
"""

import asyncio
import os

# This must be set before importing backend.database.db so its shared engine is
# configured for pytest's multiple event loops rather than with a QueuePool.
os.environ.setdefault("ENV", "test")

from unittest.mock import AsyncMock

import bcrypt
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.pool import NullPool
from sqlalchemy import text
from backend.database.db import Base


def _resolve_test_database_url() -> str:
    """Build the test database URL with safety checks.

    Raises ``RuntimeError`` if the resolved URL does not point to a database
    whose name contains "test".
    """
    url = os.getenv(
        "TEST_DATABASE_URL",
        os.getenv("DATABASE_URL", ""),
    )

    # If neither env var is set, construct from individual POSTGRES_* vars
    # but ONLY use the test-safe defaults (port 5433, db beachkings_test).
    if not url:
        url = (
            f"postgresql+asyncpg://"
            f"{os.getenv('POSTGRES_USER', 'beachkings')}:"
            f"{os.getenv('POSTGRES_PASSWORD', 'beachkings')}@"
            f"{os.getenv('POSTGRES_HOST', 'localhost')}:"
            f"{os.getenv('POSTGRES_PORT', '5433')}/"
            f"{os.getenv('POSTGRES_DB', 'beachkings_test')}"
        )

    # ── Safety gate: database name MUST contain "test" ──────────────────
    # Extract the database name (last segment after the final '/').
    db_name = url.rsplit("/", 1)[-1].split("?")[0]  # strip query params
    if "test" not in db_name.lower():
        raise RuntimeError(
            f"\n{'=' * 70}\n"
            f"  SAFETY: Refusing to run tests against database '{db_name}'.\n"
            f"  The database name must contain 'test' to prevent accidental\n"
            f"  data loss in development or production databases.\n\n"
            f"  Resolved URL: {url}\n\n"
            f"  Fix: set TEST_DATABASE_URL to a test database, e.g.:\n"
            f"    export TEST_DATABASE_URL=postgresql+asyncpg://.../{db_name}_test\n"
            f"  Or use 'make test' which runs tests in Docker with the correct URL.\n"
            f"{'=' * 70}"
        )

    return url


# Test database configuration — validated at import time so pytest fails
# immediately with a clear message rather than silently hitting the wrong DB.
TEST_DATABASE_URL = _resolve_test_database_url()


@pytest.fixture(scope="session")
def fixture_password_hash() -> str:
    """Share one valid bcrypt hash across tests that only need a user row."""
    return bcrypt.hashpw(b"fixture-password", bcrypt.gensalt()).decode()


async def _patch_missing_columns(conn):
    """Add columns to existing tables that create_all cannot alter.

    Each entry: (table, column, DDL fragment).
    Only runs ALTER if the table exists but the column does not.
    """
    patches = [
        ("photo_match_jobs", "import_result", "JSON"),
        ("photo_match_jobs", "user_id", "INTEGER REFERENCES users(id) ON DELETE SET NULL"),
        # Migration 086 — league archival
        ("leagues", "is_archived", "BOOLEAN NOT NULL DEFAULT FALSE"),
        # Migration 019
        ("matches", "ranked_intent", "BOOLEAN NOT NULL DEFAULT TRUE"),
        # Migration 024 — Google SSO
        ("users", "auth_provider", "VARCHAR NOT NULL DEFAULT 'phone'"),
        ("users", "google_id", "VARCHAR"),
        # Apple SSO
        ("users", "apple_id", "VARCHAR"),
        # Migration 026 — Account deletion
        ("users", "deletion_scheduled_at", "TIMESTAMPTZ"),
        # Migration 059 — irreversible account deletion marker
        ("users", "deleted_at", "TIMESTAMPTZ"),
        ("users", "moderation_status", "VARCHAR(20) NOT NULL DEFAULT 'active'"),
        ("users", "moderation_expires_at", "TIMESTAMPTZ"),
        ("users", "moderation_case_id", "INTEGER"),
        ("users", "moderation_updated_at", "TIMESTAMPTZ"),
        # Migration 067 — persistent deleted-player tombstone
        ("players", "deleted_at", "TIMESTAMPTZ"),
        # Migration 040 — track when a password was last changed
        ("users", "password_changed_at", "TIMESTAMPTZ"),
        # Migration 074 — revoke credentials after password replacement
        ("users", "session_version", "INTEGER NOT NULL DEFAULT 0"),
        ("refresh_tokens", "session_version", "INTEGER NOT NULL DEFAULT 0"),
        # Privacy feature — profile visibility toggles
        ("users", "profile_is_private", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("users", "show_game_history", "BOOLEAN NOT NULL DEFAULT FALSE"),
        # Migration 020 — court discovery columns on the courts table
        ("courts", "description", "TEXT"),
        ("courts", "court_count", "INTEGER"),
        ("courts", "surface_type", "VARCHAR(50)"),
        ("courts", "is_free", "BOOLEAN"),
        ("courts", "cost_info", "TEXT"),
        ("courts", "has_lights", "BOOLEAN"),
        ("courts", "has_restrooms", "BOOLEAN"),
        ("courts", "has_parking", "BOOLEAN"),
        ("courts", "parking_info", "TEXT"),
        ("courts", "nets_provided", "BOOLEAN"),
        ("courts", "hours", "TEXT"),
        ("courts", "phone", "VARCHAR(30)"),
        ("courts", "website", "VARCHAR(500)"),
        ("courts", "wind_exposure", "VARCHAR(20)"),
        ("courts", "wind_notes", "VARCHAR(140)"),
        ("courts", "sand_depth", "VARCHAR(20)"),
        ("courts", "sand_notes", "VARCHAR(140)"),
        ("courts", "latitude", "FLOAT"),
        ("courts", "longitude", "FLOAT"),
        ("courts", "average_rating", "FLOAT"),
        ("courts", "review_count", "INTEGER DEFAULT 0"),
        ("courts", "status", "VARCHAR(20) DEFAULT 'approved'"),
        ("courts", "is_active", "BOOLEAN DEFAULT TRUE"),
        ("courts", "slug", "VARCHAR(200)"),
        ("courts", "created_by", "INTEGER"),
        ("courts", "updated_by", "INTEGER"),
        ("courts", "catalog_managed", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("courts", "catalog_source", "VARCHAR(100)"),
        ("courts", "catalog_revision", "VARCHAR(64)"),
        ("regions", "is_active", "BOOLEAN NOT NULL DEFAULT TRUE"),
        ("regions", "catalog_managed", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("regions", "catalog_source", "VARCHAR(100)"),
        ("regions", "catalog_revision", "VARCHAR(64)"),
        ("locations", "is_active", "BOOLEAN NOT NULL DEFAULT TRUE"),
        ("locations", "catalog_managed", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("locations", "catalog_source", "VARCHAR(100)"),
        ("locations", "catalog_revision", "VARCHAR(64)"),
        ("court_tags", "is_active", "BOOLEAN NOT NULL DEFAULT TRUE"),
        ("court_tags", "catalog_managed", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("court_tags", "catalog_source", "VARCHAR(100)"),
        ("court_tags", "catalog_revision", "VARCHAR(64)"),
        # Migration 037 — session location metadata
        ("sessions", "location_id", "VARCHAR REFERENCES locations(id)"),
        ("sessions", "latitude", "FLOAT"),
        ("sessions", "longitude", "FLOAT"),
        # Migration 046 — expanded create-session form fields
        ("sessions", "start_time", "VARCHAR"),
        ("sessions", "session_type", "VARCHAR"),
        ("sessions", "max_players", "INTEGER"),
        ("sessions", "notes", "TEXT"),
        # Player name split columns
        ("players", "first_name", "VARCHAR NOT NULL DEFAULT ''"),
        ("players", "last_name", "VARCHAR NOT NULL DEFAULT ''"),
        # Feedback category column
        ("feedback", "category", "VARCHAR(50) NOT NULL DEFAULT 'feedback'"),
        # Migration 048 — lifetime average point differential
        ("player_global_stats", "avg_point_diff", "DOUBLE PRECISION NOT NULL DEFAULT 0"),
        # Migration 052 — direct league ownership on sessions
        ("sessions", "league_id", "INTEGER REFERENCES leagues(id) ON DELETE SET NULL"),
        # Migration 055 — per-session ranked intent
        ("sessions", "is_ranked", "BOOLEAN NOT NULL DEFAULT TRUE"),
        # Migrations 057-058 — notification lifecycle and deduplication
        ("notifications", "dismissed_at", "TIMESTAMPTZ"),
        ("notifications", "dedup_key", "VARCHAR(255)"),
        # Migration 060 — UGC safety foundation
        ("notifications", "actor_player_id", "INTEGER REFERENCES players(id) ON DELETE SET NULL"),
        # Interaction restriction revocation support
        ("interaction_restrictions", "revoked_at", "TIMESTAMPTZ"),
        # Migration 061 — installation-scoped push registration
        ("device_tokens", "installation_id", "VARCHAR(128)"),
        ("device_tokens", "unregister_secret_hash", "VARCHAR(64)"),
        ("device_tokens", "last_registered_at", "TIMESTAMPTZ DEFAULT NOW()"),
        ("direct_messages", "moderation_visibility", "VARCHAR(20) NOT NULL DEFAULT 'visible'"),
        ("league_messages", "moderation_visibility", "VARCHAR(20) NOT NULL DEFAULT 'visible'"),
        ("court_reviews", "moderation_visibility", "VARCHAR(20) NOT NULL DEFAULT 'visible'"),
        ("court_review_photos", "moderation_visibility", "VARCHAR(20) NOT NULL DEFAULT 'visible'"),
        ("court_photos", "moderation_visibility", "VARCHAR(20) NOT NULL DEFAULT 'visible'"),
        ("court_edit_suggestions", "note", "VARCHAR(280)"),
        ("court_edit_suggestions", "applied_changes", "JSONB"),
    ]
    # Migration 024 — make phone_number and password_hash nullable for Google SSO
    # Migration 045 — make verification_codes.phone_number nullable for email flows
    nullable_patches = [
        ("photo_match_jobs", "league_id"),
        ("users", "phone_number"),
        ("users", "password_hash"),
        ("verification_codes", "phone_number"),
        # Migration 050 — open-ended (rolling) seasons have no end_date
        ("seasons", "end_date"),
    ]
    for table, column in nullable_patches:
        tbl_exists = await conn.execute(
            text("SELECT 1 FROM information_schema.tables WHERE table_name = :t"), {"t": table}
        )
        if tbl_exists.scalar() is not None:
            is_nullable = await conn.execute(
                text(
                    "SELECT is_nullable FROM information_schema.columns "
                    "WHERE table_name = :t AND column_name = :c"
                ),
                {"t": table, "c": column},
            )
            row = is_nullable.scalar()
            if row and row == "NO":
                await conn.execute(
                    text(f'ALTER TABLE {table} ALTER COLUMN "{column}" DROP NOT NULL')
                )

    # Migration 024 — add unique indexes on email and google_id
    unique_index_patches = [
        ("users", "idx_users_email", "email"),
        ("users", "idx_users_google_id", "google_id"),
    ]
    for table, idx_name, column in unique_index_patches:
        idx_exists = await conn.execute(
            text("SELECT 1 FROM pg_indexes WHERE indexname = :idx"), {"idx": idx_name}
        )
        if idx_exists.scalar() is None:
            tbl_exists = await conn.execute(
                text("SELECT 1 FROM information_schema.tables WHERE table_name = :t"), {"t": table}
            )
            if tbl_exists.scalar() is not None:
                await conn.execute(
                    text(f'CREATE UNIQUE INDEX "{idx_name}" ON {table} ("{column}")')
                )

    # Migration 051 — partial unique index: at most one open-ended season per
    # league. create_all won't add it to a pre-existing seasons table.
    partial_index_patches = [
        (
            "seasons",
            "uq_seasons_open_per_league",
            "CREATE UNIQUE INDEX uq_seasons_open_per_league "
            "ON seasons (league_id) WHERE end_date IS NULL",
        ),
    ]
    # Plain column-level index patches — run after the column patches block below
    # so the column is guaranteed to exist before the index is created.
    column_index_patches = [
        # Migration 052 — index on sessions.league_id (column added in patches list above)
        (
            "sessions",
            "league_id",
            "idx_sessions_league",
            "CREATE INDEX IF NOT EXISTS idx_sessions_league ON sessions (league_id)",
        ),
        (
            "notifications",
            "dedup_key",
            "idx_notifications_dedup_key",
            "CREATE INDEX IF NOT EXISTS idx_notifications_dedup_key ON notifications (dedup_key)",
        ),
        (
            "notifications",
            "dedup_key",
            "uq_notifications_user_active_dedup",
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_active_dedup "
            "ON notifications (user_id, dedup_key) "
            "WHERE dedup_key IS NOT NULL AND dismissed_at IS NULL",
        ),
        (
            "device_tokens",
            "installation_id",
            "uq_device_tokens_installation_id",
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_device_tokens_installation_id "
            "ON device_tokens (installation_id)",
        ),
    ]
    for table, idx_name, ddl in partial_index_patches:
        idx_exists = await conn.execute(
            text("SELECT 1 FROM pg_indexes WHERE indexname = :idx"), {"idx": idx_name}
        )
        if idx_exists.scalar() is None:
            tbl_exists = await conn.execute(
                text("SELECT 1 FROM information_schema.tables WHERE table_name = :t"), {"t": table}
            )
            if tbl_exists.scalar() is not None:
                await conn.execute(text(ddl))

    # Migration 021 — change court_edit_suggestions.changes from Text to JSONB
    type_patches = [
        ("court_edit_suggestions", "changes", "JSONB", "text"),
    ]
    for table, column, target_type, old_type in type_patches:
        tbl_exists = await conn.execute(
            text("SELECT 1 FROM information_schema.tables WHERE table_name = :t"), {"t": table}
        )
        if tbl_exists.scalar() is not None:
            col_type = await conn.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_name = :t AND column_name = :c"
                ),
                {"t": table, "c": column},
            )
            current_type = col_type.scalar()
            if current_type and current_type == old_type:
                await conn.execute(
                    text(
                        f'ALTER TABLE {table} ALTER COLUMN "{column}" '
                        f'TYPE {target_type} USING "{column}"::{target_type.lower()}'
                    )
                )

    for table, column, ddl in patches:
        tbl_exists = await conn.execute(
            text("SELECT 1 FROM information_schema.tables WHERE table_name = :t"), {"t": table}
        )
        if tbl_exists.scalar() is None:
            continue  # table doesn't exist yet; create_all will handle it
        col_exists = await conn.execute(
            text(
                "SELECT 1 FROM information_schema.columns "
                "WHERE table_name = :t AND column_name = :c"
            ),
            {"t": table, "c": column},
        )
        if col_exists.scalar() is None:
            await conn.execute(text(f'ALTER TABLE {table} ADD COLUMN "{column}" {ddl}'))

    # Migration 062 expands the resolution lifecycle. Existing reusable test
    # databases need the altered constraint because create_all cannot replace it.
    suggestions_exists = await conn.execute(
        text("SELECT 1 FROM information_schema.tables WHERE table_name = 'court_edit_suggestions'")
    )
    if suggestions_exists.scalar() is not None:
        await conn.execute(
            text(
                "ALTER TABLE court_edit_suggestions "
                "DROP CONSTRAINT IF EXISTS ck_court_edit_suggestions_status"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE court_edit_suggestions ADD CONSTRAINT "
                "ck_court_edit_suggestions_status CHECK "
                "(status IN ('pending', 'approved', 'partially_applied', 'rejected'))"
            )
        )

    # Column-level index patches — run after the patches loop so their columns exist.
    for table, column, idx_name, ddl in column_index_patches:
        col_exists = await conn.execute(
            text(
                "SELECT 1 FROM information_schema.columns "
                "WHERE table_name = :t AND column_name = :c"
            ),
            {"t": table, "c": column},
        )
        if col_exists.scalar() is not None:
            # Column exists; create the index only if it doesn't exist yet
            idx_exists = await conn.execute(
                text("SELECT 1 FROM pg_indexes WHERE indexname = :idx"), {"idx": idx_name}
            )
            if idx_exists.scalar() is None:
                await conn.execute(text(ddl))

    # Migration 058 replaces the directional all-history constraint with an
    # unordered pending-only index. Existing rows are audited, never rewritten.
    friend_requests_exists = await conn.execute(
        text("SELECT 1 FROM information_schema.tables WHERE table_name = 'friend_requests'")
    )
    if friend_requests_exists.scalar() is not None:
        pending_duplicates = await conn.execute(
            text(
                "SELECT 1 FROM friend_requests WHERE status = 'pending' "
                "GROUP BY LEAST(sender_player_id, receiver_player_id), "
                "GREATEST(sender_player_id, receiver_player_id) "
                "HAVING COUNT(*) > 1 LIMIT 1"
            )
        )
        if pending_duplicates.scalar() is not None:
            raise RuntimeError(
                "Test database has duplicate pending friend requests; refusing "
                "to rewrite them. Use a fresh test database."
            )
        old_constraint = await conn.execute(
            text("SELECT 1 FROM pg_constraint WHERE conname = 'uq_friend_request_sender_receiver'")
        )
        if old_constraint.scalar() is not None:
            await conn.execute(
                text(
                    "ALTER TABLE friend_requests DROP CONSTRAINT uq_friend_request_sender_receiver"
                )
            )
        pending_index = await conn.execute(
            text("SELECT 1 FROM pg_indexes WHERE indexname = 'uq_friend_requests_pending_pair'")
        )
        if pending_index.scalar() is None:
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX uq_friend_requests_pending_pair "
                    "ON friend_requests ("
                    "LEAST(sender_player_id, receiver_player_id), "
                    "GREATEST(sender_player_id, receiver_player_id)"
                    ") WHERE status = 'pending'"
                )
            )


def _create_test_engine():
    # Use NullPool to avoid connection reuse issues across event loops
    # This is slower but prevents "Future attached to different loop" errors
    return create_async_engine(
        TEST_DATABASE_URL,
        echo=False,
        poolclass=NullPool,  # No connection pooling - each operation gets a new connection
        pool_pre_ping=True,
        # Defense in depth: bound how long any statement / lock-wait can block.
        # If a background task leaks and holds a lock, the next test's TRUNCATE
        # fails fast (lock_timeout) instead of hanging the whole suite forever —
        # so one DB issue can no longer poison every later test.
        connect_args={
            "timeout": 10,  # connection-acquisition timeout (seconds)
            "server_settings": {
                "lock_timeout": "5000",  # ms: abort if a lock isn't granted in 5s
                "statement_timeout": "30000",  # ms: no single query runs past 30s
            },
        },
    )


@pytest.fixture(scope="session")
def prepare_test_schema():
    """Initialize the schema once for the database used by this pytest run."""

    async def initialize():
        engine = _create_test_engine()
        try:
            async with engine.begin() as conn:
                # create_all cannot update tables from a persistent test volume.
                await _patch_missing_columns(conn)
                await conn.run_sync(Base.metadata.create_all)
        finally:
            await engine.dispose()

    asyncio.run(initialize())


@pytest_asyncio.fixture(scope="function")
async def test_engine(prepare_test_schema):
    """Create a database engine and session factory for one test."""
    engine = _create_test_engine()

    # Monkey-patch AsyncSessionLocal to use the test engine
    # This ensures that code using db.AsyncSessionLocal() (like stats_queue._run_calculation)
    # uses the same database connection as the test fixtures
    from backend.database import db

    test_session_maker = async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autocommit=False,
        autoflush=False,
    )
    # Store original for cleanup
    original_async_session_local = db.AsyncSessionLocal
    # Replace with test session maker
    db.AsyncSessionLocal = test_session_maker

    yield engine

    # Drain in-flight stats-calc background tasks BEFORE disposing the engine.
    # enqueue_calculation() spawns detached tasks that open their own session via
    # the monkeypatched AsyncSessionLocal; if one outlives its test it keeps a
    # connection/lock open and deadlocks the next test's TRUNCATE (the historical
    # "async-fixture timeout cascade"). Draining here removes the cause.
    # Best-effort: teardown must never fail on a background job error.
    try:
        from backend.services.stats.stats_queue import get_stats_queue

        await get_stats_queue().drain(cancel=True)
    except Exception:
        pass

    # Dispose the app's shared runtime engine (a QueuePool created once at import).
    # Route tests reach it through the app lifespan (init_database / background
    # worker), and its pooled connections would otherwise be reused across the
    # per-function event loops — the "Future attached to a different loop" errors
    # that then hold locks and make the next test's TRUNCATE fail on dirty state.
    # Disposing here forces each test to open fresh connections on its own loop.
    try:
        await db.engine.dispose()
    except Exception:
        pass

    # Restore original AsyncSessionLocal
    db.AsyncSessionLocal = original_async_session_local

    # Cleanup - dispose the engine without dropping tables.
    # Tables are already truncated at the start of each test via db_session,
    # so drop_all is not needed here and would cause AccessExclusiveLock
    # deadlocks when other tests have open connections to the same tables.
    try:
        await engine.dispose(close=True)
    except Exception:
        pass  # Ignore cleanup errors


@pytest_asyncio.fixture
async def db_session(test_engine):
    """
    Create a test database session with automatic cleanup.
    Tables are truncated before each test to ensure clean state.
    """
    async_session_maker = async_sessionmaker(
        test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    # Truncate all tables before test to ensure clean state
    # Use a separate connection to ensure truncation is visible
    # Wrap in try/except to handle connection errors gracefully
    try:
        # Create a fresh connection for truncation
        async with test_engine.connect() as truncate_conn:
            async with truncate_conn.begin():
                # Get all table names from the database
                result = await truncate_conn.execute(
                    text("""
                        SELECT tablename FROM pg_tables 
                        WHERE schemaname = 'public' 
                        AND tablename NOT LIKE 'pg_%'
                        AND tablename NOT LIKE 'alembic_%'
                        ORDER BY tablename
                    """)
                )
                tables = [row[0] for row in result.fetchall()]

                if tables:
                    # Use CASCADE to handle foreign key constraints
                    # Disable triggers temporarily for faster truncation
                    await truncate_conn.execute(text("SET session_replication_role = 'replica'"))

                    # Truncate all tables with CASCADE to handle dependencies
                    table_list = ", ".join(f'"{table}"' for table in tables)
                    await truncate_conn.execute(
                        text(f"TRUNCATE TABLE {table_list} RESTART IDENTITY CASCADE")
                    )

                    await truncate_conn.execute(text("SET session_replication_role = 'origin'"))
            # Connection is closed when exiting the context
    except Exception:
        # If truncation fails completely, just continue - test isolation may be affected
        # but connection cleanup errors shouldn't prevent tests from running
        pass

    # Yield session for test
    async with async_session_maker() as session:
        try:
            yield session
        finally:
            # Ensure session is properly closed
            # Use try/except to handle cases where session is already closed
            try:
                await session.rollback()
            except Exception:
                pass
            try:
                await session.close()
            except Exception:
                pass


@pytest.fixture
def phone_auth_enabled(monkeypatch):
    """Exercise legacy phone behavior with the release switch enabled."""
    from backend.api.routes import auth

    monkeypatch.setattr(auth, "_require_phone_auth", AsyncMock())
