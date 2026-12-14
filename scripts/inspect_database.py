"""Read-only identity and catalog check for a private PostgreSQL target."""
import argparse
import json

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from backend.config import make_engine


def inspect(variable):
    with make_engine(variable).connect() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        row = conn.execute(text("""
            SELECT current_database() AS database,
                   current_setting('server_version') AS server_version,
                   EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                           WHERE n.nspname='auth' AND c.relname='users') AS supabase_auth_schema,
                   to_regclass('english_connection.alembic_version') IS NOT NULL AS app_migrations,
                   COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS database_session_tls
        """)).mappings().one()
        tables = conn.scalars(text("""
            SELECT tablename FROM pg_tables WHERE schemaname = 'english_connection'
            ORDER BY tablename
        """)).all()
        return {**row, "client_tls": bool(conn.connection.driver_connection.pgconn.ssl_in_use),
                "app_tables": tables}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variable", choices=["DATABASE_URL", "MIGRATION_DATABASE_URL", "IMPORT_DATABASE_URL"],
                        default="MIGRATION_DATABASE_URL")
    args = parser.parse_args()
    try:
        print(json.dumps(inspect(args.variable), indent=2))
    except (RuntimeError, ValueError, SQLAlchemyError) as error:
        message = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        parser.exit(1, f"Database inspection failed: {message}\n")
