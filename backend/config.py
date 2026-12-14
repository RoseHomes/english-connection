"""Database configuration. FastAPI and the importer receive separate URLs in deployment."""
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

ROOT = Path(__file__).resolve().parents[1]
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
SUPABASE_CA = ROOT / "backend" / "data" / "supabase-ca.crt"


def database_url(variable="DATABASE_URL", *, serverless=False):
    if not serverless:
        load_dotenv(ROOT / ".env")
    raw = os.environ.get(variable)
    if not raw:
        raise RuntimeError(f"{variable} is missing")
    try:
        url = make_url(raw)
    except (ArgumentError, ValueError):
        raise RuntimeError(f"{variable} is not a valid PostgreSQL URL") from None
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+psycopg")
    if url.drivername != "postgresql+psycopg" or not url.host or not url.database:
        raise RuntimeError(f"{variable} must use postgresql+psycopg with an explicit host and database")
    if serverless:
        if (
            not url.host.endswith(".pooler.supabase.com")
            or url.port != 6543
            or not (url.username or "").startswith("ec_runtime.")
            or not url.password
        ):
            raise RuntimeError(f"{variable} must use ec_runtime through the Supabase transaction pooler")
        # Pin the verified pooler CA and ignore developer-machine paths in the URL.
        return url.set(query={
            "sslmode": "verify-full",
            "sslrootcert": str(SUPABASE_CA),
        })
    if url.host not in LOCAL_HOSTS and url.query.get("sslmode") not in {
        "require", "verify-ca", "verify-full",
    }:
        raise RuntimeError(f"{variable} requires TLS for non-loopback hosts")
    if (
        variable == "DATABASE_URL"
        and url.host.endswith(".pooler.supabase.com")
        and url.port == 6543
        and url.query.get("sslmode") == "verify-full"
        and "sslrootcert" not in url.query
    ):
        return url.update_query_dict({"sslrootcert": str(SUPABASE_CA)})
    return url


def make_engine(variable="DATABASE_URL", *, serverless=False):
    url = database_url(variable, serverless=serverless)
    connect_args = {"connect_timeout": 8}
    if url.host.endswith(".pooler.supabase.com") and url.port == 6543:
        connect_args["prepare_threshold"] = None
    pool_options = {"pool_size": 1, "max_overflow": 0, "pool_timeout": 8, "pool_recycle": 300} if serverless else {}
    return create_engine(url, pool_pre_ping=True, connect_args=connect_args, hide_parameters=True, **pool_options)
