"""Report whether the database is empty before the entrypoint applies migrations.

Print ``fresh`` or ``existing`` so the caller can apply the committed venue
catalog on first startup. Alembic owns schema changes in both cases.
"""

from __future__ import annotations

import asyncio

from sqlalchemy import text

from backend.database.db import engine


async def _detect_state() -> str:
    """Return ``fresh`` for an empty public schema, otherwise ``existing``."""
    try:
        async with engine.connect() as conn:
            result = await conn.execute(
                text(
                    "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
                )
            )
            return "fresh" if result.scalar_one() == 0 else "existing"
    finally:
        await engine.dispose()


def main() -> None:
    """Emit the database state token."""
    print(asyncio.run(_detect_state()))


if __name__ == "__main__":
    main()
