"""change_location_primary_key_to_location_id

Revision ID: 005
Revises: 004
Create Date: 2025-01-XX XX:XX:XX.XXXXXX

Change Location primary key from id (Integer) to id (String, using hub_id from CSV).
Rename players.default_location_id to location_id.
Update all foreign key references in players, leagues, and courts tables to use String type.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text

# revision identifiers, used by Alembic.
revision = "005"
down_revision = "004"
branch_labels = None
depends_on = None


def _column_exists(table: str, column: str) -> bool:
    """Check if a column exists on a table (used for idempotent migrations)."""
    conn = op.get_bind()
    result = conn.execute(
        text(
            "SELECT 1 FROM information_schema.columns "
            "WHERE table_name = :table AND column_name = :column"
        ),
        {"table": table, "column": column},
    )
    return result.scalar() is not None


def _get_fks_referencing_table(referenced_table: str) -> list:
    """Return all foreign key constraints referencing the given table.

    Returns list of dicts with keys: constraint_name, table_name, column_name,
    foreign_column_name.
    """
    conn = op.get_bind()
    rows = conn.execute(
        text("""
            SELECT
                tc.constraint_name,
                tc.table_name,
                kcu.column_name,
                ccu.column_name AS foreign_column_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
                AND tc.table_schema = kcu.table_schema
            JOIN information_schema.constraint_column_usage ccu
                ON tc.constraint_name = ccu.constraint_name
                AND tc.table_schema = ccu.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
                AND ccu.table_name = :ref_table
        """),
        {"ref_table": referenced_table},
    ).fetchall()
    return [
        {
            "constraint_name": r[0],
            "table_name": r[1],
            "column_name": r[2],
            "foreign_column_name": r[3],
        }
        for r in rows
    ]


def upgrade() -> None:
    # Earlier bootstraps created tables from live models, which may already
    # have location_id (String) rather than default_location_id (Integer).
    needs_player_rename = _column_exists("players", "default_location_id")
    # If locations still has an integer "id" alongside "location_id", we need the PK swap.
    needs_pk_swap = _column_exists("locations", "location_id") and _column_exists(
        "locations", "id"
    )

    if not needs_player_rename and not needs_pk_swap:
        # The location keys already have the new format.
        return

    # Step 1: Ensure all locations have a location_id (hub_id from CSV)
    # This should already be populated from the seed script, but verify
    if _column_exists("locations", "location_id"):
        op.execute(
            text("""
            UPDATE locations
            SET location_id = 'temp_' || id::text
            WHERE location_id IS NULL
        """)
        )

    # Step 2: Update foreign key columns to String type
    # First, we need to map existing integer IDs to location_id strings

    # Create a temporary mapping table
    if needs_pk_swap:
        op.execute(
            text("""
            CREATE TEMP TABLE location_id_mapping AS
            SELECT id AS old_id, location_id AS new_id
            FROM locations
        """)
        )

    # Step 3: Update players.default_location_id
    if needs_player_rename:
        # First, add a temporary column to store the string values
        op.add_column("players", sa.Column("location_id_temp", sa.String(), nullable=True))

        # Populate the temporary column with mapped location_id strings
        op.execute(
            text("""
            UPDATE players p
            SET location_id_temp = (
                SELECT new_id::text
                FROM location_id_mapping m
                WHERE m.old_id = p.default_location_id
            )
            WHERE p.default_location_id IS NOT NULL
        """)
        )

        # Drop the old column
        op.drop_constraint(
            "fk_players_default_location_id", "players", type_="foreignkey", if_exists=True
        )
        op.drop_column("players", "default_location_id")

        # Rename temporary column to location_id
        op.alter_column("players", "location_id_temp", new_column_name="location_id")

    # Step 4: Update leagues.location_id (Integer → String)
    if needs_pk_swap:
        # Add temporary column
        op.add_column("leagues", sa.Column("location_id_temp", sa.String(), nullable=True))

        # Populate temporary column
        op.execute(
            text("""
            UPDATE leagues l
            SET location_id_temp = (
                SELECT new_id::text
                FROM location_id_mapping m
                WHERE m.old_id = l.location_id
            )
            WHERE l.location_id IS NOT NULL
        """)
        )

        # Drop old column and rename
        op.drop_column("leagues", "location_id")
        op.alter_column("leagues", "location_id_temp", new_column_name="location_id")

    # Step 5: Update courts.location_id (Integer → String)
    if needs_pk_swap:
        # Add temporary column (nullable first, we'll make it NOT NULL after populating)
        op.add_column("courts", sa.Column("location_id_temp", sa.String(), nullable=True))

        # Populate temporary column
        op.execute(
            text("""
            UPDATE courts c
            SET location_id_temp = (
                SELECT new_id::text
                FROM location_id_mapping m
                WHERE m.old_id = c.location_id
            )
            WHERE c.location_id IS NOT NULL
        """)
        )

        # Verify all courts have a mapped location_id (courts.location_id is NOT NULL)
        # This will raise an error if any courts don't have a match
        op.execute(
            text("""
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM courts WHERE location_id_temp IS NULL) THEN
                    RAISE EXCEPTION 'Some courts have unmapped location_id values';
                END IF;
            END $$;
        """)
        )

        # Drop old column and rename
        op.drop_constraint("fk_courts_location_id", "courts", type_="foreignkey", if_exists=True)
        op.drop_column("courts", "location_id")
        op.alter_column("courts", "location_id_temp", new_column_name="location_id")

        # Make it NOT NULL
        op.alter_column("courts", "location_id", nullable=False)

    # Step 6: Dynamically drop ALL foreign key constraints referencing locations.
    # This handles FKs regardless of naming convention (create_all vs explicit)
    # and includes tables added after this migration was originally written
    # (e.g., kob_tournaments).
    location_fks = _get_fks_referencing_table("locations")
    for fk in location_fks:
        op.drop_constraint(fk["constraint_name"], fk["table_name"], type_="foreignkey")

    if needs_pk_swap:
        # Step 7: Make location_id NOT NULL
        op.alter_column("locations", "location_id", nullable=False, existing_nullable=True)

        # Step 8: Drop the old primary key constraint and old id column
        op.drop_constraint("locations_pkey", "locations", type_="primary")
        op.drop_column("locations", "id")

        # Step 9: Rename location_id to id (now the primary key)
        op.alter_column("locations", "location_id", new_column_name="id")
        op.create_primary_key("locations_pkey", "locations", ["id"])

    # Step 10: Recreate all foreign key constraints pointing to locations.id
    for fk in location_fks:
        op.create_foreign_key(
            fk["constraint_name"],
            fk["table_name"],
            "locations",
            [fk["column_name"]],
            ["id"],
        )

    # Step 11: Clean up any temporary ids we created
    op.execute(
        text("""
        DELETE FROM locations
        WHERE id LIKE 'temp_%'
    """)
    )

    # Dropping the old columns also dropped their foreign keys before Step 6
    # could record them. Recreate these keys after the temporary IDs are gone.
    conn = op.get_bind()
    for table, was_remapped in (
        ("players", needs_player_rename),
        ("leagues", needs_pk_swap),
        ("courts", needs_pk_swap),
    ):
        if not was_remapped:
            continue
        constraint = f"fk_{table}_location_id"
        op.create_foreign_key(
            constraint, table, "locations", ["location_id"], ["id"], postgresql_not_valid=True
        )
        # Legacy rows can still reference a deleted temporary ID. Preserve
        # those rows while requiring valid locations for new references.
        has_orphans = conn.scalar(
            text(f"""
            SELECT EXISTS (
                SELECT 1 FROM {table} AS located
                LEFT JOIN locations ON locations.id = located.location_id
                WHERE located.location_id IS NOT NULL AND locations.id IS NULL
            )
            """)
        )
        if not has_orphans:
            op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {constraint}")


def downgrade() -> None:
    # This is a complex downgrade - we'd need to recreate integer IDs
    # For now, we'll just note that downgrade is not fully supported
    # In practice, you'd need to:
    # 1. Add back id column with autoincrement
    # 2. Populate it with sequential integers
    # 3. Update foreign keys back to integers
    # 4. Change primary key back to id
    # 5. Drop location_id primary key constraint

    raise NotImplementedError(
        "Downgrade not implemented - this migration changes primary key structure"
    )
