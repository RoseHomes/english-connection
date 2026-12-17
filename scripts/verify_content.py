"""Verify source bytes, published versions, normalized content and database privileges."""
import argparse
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError

from backend import db
from backend.config import make_engine
from backend.media import STORAGE_KEY
from scripts.import_content import TABLES, lexeme_id, rows_for, validate

SECURITY_SQL = """
SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb,
       has_schema_privilege(rolname, 'english_connection', 'USAGE') AS schema_usage,
       has_column_privilege(rolname, 'english_connection.chapter_version', 'source_payload', 'SELECT') AS raw_read,
       has_column_privilege(rolname, 'english_connection.chapter', 'published_version', 'UPDATE') AS publish,
       has_table_privilege(rolname, 'english_connection.activity', 'INSERT') AS insert_activity,
       has_table_privilege(rolname, 'english_connection.activity', 'DELETE') AS delete_activity
FROM pg_roles WHERE rolname IN ('ec_runtime', 'ec_import', 'anon', 'authenticated', 'service_role', 'authenticator')
ORDER BY rolname
"""


class VerificationError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def table_inventory(conn):
    tables = conn.scalars(text("""
        SELECT tablename FROM pg_tables WHERE schemaname='english_connection' ORDER BY tablename
    """)).all()
    constraints = conn.execute(text("""
        SELECT rel.relname AS table_name, con.contype AS type, con.convalidated AS validated,
               pg_get_constraintdef(con.oid) AS definition
        FROM pg_constraint con JOIN pg_class rel ON rel.oid=con.conrelid
        JOIN pg_namespace n ON n.oid=rel.relnamespace
        WHERE n.nspname='english_connection' ORDER BY rel.relname, con.conname
    """)).mappings()
    return tables, [dict(row) for row in constraints]


def compare_records(conn, table, collection, sources):
    expected = {
        (row["chapter_id"], row["version_id"], row["source_id"]): row
        for source in sources for row in rows_for(source, table, collection)
    }
    fields = set().union(*(row.keys() for row in expected.values()))
    if not fields:
        fields = {"chapter_id", "version_id", "source_id"}
    query = select(*(table.c[name] for name in sorted(fields))).join(
        db.chapters, (table.c.chapter_id == db.chapters.c.id)
        & (table.c.version_id == db.chapters.c.published_version),
    ).where(db.chapters.c.id.in_({source.chapter.id for source in sources}))
    count = 0
    for row in conn.execute(query).mappings():
        key = (row["chapter_id"], row["version_id"], row["source_id"])
        original = expected.pop(key, None)
        recorded = dict(row)
        if (table is db.media and original and original["state"] == "pending" and recorded["state"] == "ready"
                and STORAGE_KEY.fullmatch(recorded["storage_key"] or "")
                and recorded["locale"] == "en-US" and recorded["voice"] and recorded["generation_version"]):
            # Published media updates operational fields. The original request,
            # revision, position and source text hash still have to match.
            for field in ("state", "locale", "voice", "generation_version", "storage_key"):
                recorded[field] = original[field]
        require(recorded == original, f"Normalized {table.name} differs at {key[0]}/{key[2]}")
        count += 1
    require(not expected, f"Missing {table.name} records: {len(expected)}")
    return count


def verify(conn, sources):
    report = {}
    conn.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
    report["client_tls"] = bool(conn.connection.driver_connection.pgconn.ssl_in_use)
    report["database_session_tls"] = conn.scalar(text("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()"))
    report["revision"] = conn.scalar(text("SELECT version_num FROM english_connection.alembic_version"))
    table_names, constraints = table_inventory(conn)
    report.update(table_count=len(table_names), tables=table_names, constraints=constraints)
    require(all(row["validated"] for row in constraints), "One or more database constraints are not validated")
    require(set(db.metadata.tables) <= {f"{db.SCHEMA}.{name}" for name in table_names}, "Application tables are missing")

    by_id = {s.chapter.id: s for s in sources}
    rows = conn.execute(select(db.versions, db.chapters.c.sequence).join(
        db.chapters, (db.versions.c.chapter_id == db.chapters.c.id)
        & (db.versions.c.version_id == db.chapters.c.published_version),
    ))
    seen, extra = set(), []
    for row in rows.mappings():
        cid = row["chapter_id"]
        if cid not in by_id:
            extra.append(cid)
            continue
        source = by_id[cid]
        require((row["version_id"], row["source_hash"], row["source_payload"])
                == (source.version, source.digest, source.raw), f"Source archive or active version differs for {cid}")
        require(row["sequence"] == source.chapter.sequence, f"Curriculum order differs for {cid}")
        require(row["schema_version"] == source.chapter.schema_version
                and row["source_path"] == source.path, f"Source provenance differs for {cid}")
        seen.add(cid)
    require(seen == by_id.keys(), f"Missing published chapters: {len(by_id.keys() - seen)}")
    report["verified_chapters"] = len(seen)
    report["version_rows"] = conn.scalar(select(func.count()).select_from(db.versions))
    report["other_published_chapters"] = extra
    report["published_records"] = {table.name: compare_records(conn, table, kind, sources)
                                   for kind, table in TABLES.items()}

    expected_refs = {(s.chapter.id, s.version, p) for s in sources for p in s.chapter.prerequisites}
    actual_refs = set(conn.execute(select(db.prerequisites).join(
        db.chapters, (db.prerequisites.c.chapter_id == db.chapters.c.id)
        & (db.prerequisites.c.version_id == db.chapters.c.published_version),
    ).where(db.chapters.c.id.in_(by_id))).tuples())
    require(expected_refs == actual_refs, "Published prerequisite edges differ from source")
    report["verified_prerequisites"] = len(actual_refs)

    lexemes = {lexeme_id(item): (item["en"], item["pos"]) for s in sources for item in s.raw["vocabulary"]}
    for lexeme, spelling, pos in conn.execute(select(db.lexemes)):
        if lexeme in lexemes:
            require(lexemes.pop(lexeme) == (spelling, pos), "A lexical form differs from source")
    require(not lexemes, "One or more lexical forms are missing")
    report["total_lexemes"] = conn.scalar(select(func.count()).select_from(db.lexemes))
    report["constraint_counts"] = dict(Counter(row["type"] for row in constraints))
    roles = [dict(row) for row in conn.execute(text(SECURITY_SQL)).mappings()]
    for role in roles:
        if role["rolname"] in {"anon", "authenticated", "service_role", "authenticator"}:
            require(not role["schema_usage"], "A managed API role can access the application schema")
        if role["rolname"] in {"ec_import", "ec_runtime"}:
            require(not any(role[key] for key in ("rolsuper", "rolbypassrls", "rolcreaterole", "rolcreatedb")),
                    "An application role has elevated privileges")
            importer = role["rolname"] == "ec_import"
            require(role["schema_usage"] and not role["delete_activity"]
                    and role["raw_read"] == role["publish"] == role["insert_activity"] == importer,
                    "Application role grants differ from the planned separation")
    report["role_privileges"] = roles
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    try:
        sources, validation = validate(args.root)
        require(sources and not validation["errors"], "Source validation failed")
        with make_engine("MIGRATION_DATABASE_URL").connect() as conn:
            report = verify(conn, sources)
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf8")
        print(f"Verified {report['verified_chapters']} published chapters against local source bytes and records.")
        print(f"Verified {report['table_count']} application tables and {len(report['constraints'])} constraints.")
    except (RuntimeError, ValueError, SQLAlchemyError) as error:
        detail = str(error) if isinstance(error, VerificationError) else type(error).__name__
        parser.exit(1, f"Verification failed: {detail}\n")


if __name__ == "__main__":
    main()
