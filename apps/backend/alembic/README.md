# Alembic Migrations

This directory contains database migrations managed by Alembic.

## Running Migrations

Run this from the repository root after configuring `DATABASE_URL`.

```bash
(cd apps/backend && PYTHONPATH=.. ../../venv/bin/python -m alembic upgrade head)
```

Docker runs the same upgrade on startup. It applies the venue catalog when
starting from an empty database. For a fresh local database outside Docker,
apply the catalog after migrations complete.

```bash
PYTHONPATH=apps venv/bin/python -m backend.scripts.sync_catalog --apply
```

## Creating New Migrations

### Generate a migration from model changes

```bash
(cd apps/backend && PYTHONPATH=.. ../../venv/bin/python -m alembic revision --autogenerate -m "description_of_changes")
```

### Create an empty migration

```bash
(cd apps/backend && PYTHONPATH=.. ../../venv/bin/python -m alembic revision -m "description_of_changes")
```

## Migration Commands

- `alembic current` - Show current database revision
- `alembic history` - Show migration history
- `alembic upgrade head` - Apply all pending migrations
- `alembic upgrade +1` - Apply next migration
- `alembic downgrade -1` - Rollback last migration
- `alembic downgrade <revision>` - Rollback to specific revision
- `alembic downgrade base` - Rollback all migrations (drop all tables)

## Migration Files

All migration files are stored in `alembic/versions/` and follow the naming pattern:
`<revision_id>_<description>.py`

Each migration file contains:
- `upgrade()` - Function to apply the migration
- `downgrade()` - Function to rollback the migration

## Notes

- Migrations are sequential and tracked in the `alembic_version` table in the database
- Always review auto-generated migrations before applying them
- Test migrations on a development database first
- Add a new revision for changes to a versioned database.
- Revision `001` reads a frozen SQL baseline. It previously read the live ORM
  models, which created tables belonging to later revisions on empty databases.
  The frozen baseline is only used when Alembic runs revision `001`.
