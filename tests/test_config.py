import pytest

from backend.config import SUPABASE_CA, database_url, make_engine


def test_serverless_engine_uses_verified_transaction_pooler(monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://ec_runtime.example:test@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
        "?sslmode=disable&sslrootcert=local/ignored.crt",
    )
    engine = make_engine(serverless=True)
    try:
        assert engine.url.query == {"sslmode": "verify-full", "sslrootcert": str(SUPABASE_CA)}
        assert SUPABASE_CA.is_file()
        assert engine.pool.size() == 1
    finally:
        engine.dispose()


@pytest.mark.parametrize("user,port", [("postgres.example", 6543), ("ec_runtime.example", 5432)])
def test_serverless_requires_restricted_transaction_pooler(monkeypatch, user, port):
    monkeypatch.setenv("DATABASE_URL", f"postgresql://{user}:test@aws-0-ap-south-1.pooler.supabase.com:{port}/postgres")
    with pytest.raises(RuntimeError, match="ec_runtime through the Supabase transaction pooler"):
        database_url(serverless=True)


def test_postgresql_dashboard_uri_uses_psycopg(monkeypatch):
    monkeypatch.setenv("MIGRATION_DATABASE_URL", "postgresql://owner@example.invalid/db?sslmode=verify-full")
    url = database_url("MIGRATION_DATABASE_URL")
    assert url.drivername == "postgresql+psycopg"
    assert url.query["sslmode"] == "verify-full"


def test_remote_connection_requires_tls(monkeypatch):
    monkeypatch.setenv("MIGRATION_DATABASE_URL", "postgresql://owner@example.invalid/db?sslmode=prefer")
    with pytest.raises(RuntimeError, match="requires TLS"):
        database_url("MIGRATION_DATABASE_URL")
