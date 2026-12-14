import os

from alembic import context
from sqlalchemy import create_engine, text

from backend.config import database_url
from backend.db import metadata

url = database_url("MIGRATION_DATABASE_URL")
settings = {
    "target_metadata": metadata,
    "include_schemas": True,
    "version_table_schema": "english_connection",
}
create_schema = "CREATE SCHEMA IF NOT EXISTS english_connection"


def run_online():
    expected = os.environ.get("EC_CONFIRMED_DATABASE")
    if not expected or expected != url.database:
        raise RuntimeError("Inspect the migration target and set EC_CONFIRMED_DATABASE to its database name")
    engine = create_engine(url, hide_parameters=True, connect_args={"connect_timeout": 8})
    with engine.begin() as conn:
        if conn.scalar(text("SELECT current_database()")) != expected:
            raise RuntimeError("Connected to a different database")
        # A pre-existing application schema must have our Alembic marker.
        familiar = conn.execute(text("""
            SELECT to_regnamespace('english_connection') IS NULL,
                   to_regclass('english_connection.alembic_version') IS NOT NULL
        """)).one()
        if not any(familiar):
            raise RuntimeError("Existing application schema has no Alembic marker")
        conn.execute(text(create_schema))
        context.configure(connection=conn, **settings)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    context.configure(url=url, literal_binds=True, **settings)
    with context.begin_transaction():
        context.execute(create_schema)
        context.run_migrations()
else:
    run_online()
