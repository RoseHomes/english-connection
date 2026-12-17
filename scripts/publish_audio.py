"""Attach verified assets using existing media columns and scoped, conditional writes."""
import os
import sqlite3
from concurrent.futures import ThreadPoolExecutor, as_completed
from time import monotonic
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError

from backend import db
from backend.config import ROOT, make_engine
from scripts.audio_generation import ASSET_NAMESPACE, asset_path, read_cache, retry
from scripts.audio_recipes import atomic_write, digest_bytes, json_bytes


def storage_config():
    configured = os.getenv("EC_AUDIO_STORE", "").rstrip("/")
    parsed = urlsplit(configured)
    if (parsed.scheme != "https" or not parsed.hostname or not parsed.hostname.endswith(".supabase.co")
            or parsed.netloc != parsed.hostname or not parsed.path.startswith("/storage/v1/object/public/")
            or len(parsed.path.split("/")) != 6 or not parsed.path.split("/")[-1]
            or parsed.query or parsed.fragment):
        raise ValueError("EC_AUDIO_STORE must be the HTTPS public URL of a Supabase audio bucket.")
    return configured, parsed.path.rsplit("/", 1)[1]


class SupabaseAudio:
    def __init__(self, workers=8):
        self.origin, self.bucket = storage_config()
        self.upload = self.origin.replace("/object/public/", "/object/", 1)
        self.token = os.getenv("EC_AUDIO_UPLOAD_KEY")
        if not self.token:
            raise ValueError("EC_AUDIO_UPLOAD_KEY is required for Supabase publication.")
        self.headers = {"apikey": self.token}
        if self.token.startswith("eyJ"):
            self.headers["Authorization"] = "Bearer " + self.token

        limits = httpx.Limits(max_connections=workers, max_keepalive_connections=workers)
        self.client = httpx.Client(limits=limits, timeout=30)

    def close(self):
        self.client.close()

    def check_access(self):
        endpoint = self.origin.split("/object/public/", 1)[0] + f"/bucket/{self.bucket}"
        try:
            response = self.client.get(endpoint, headers=self.headers)
            response.raise_for_status()
            bucket = response.json()
        except httpx.HTTPStatusError as error:
            raise ValueError(
                f"Storage credential cannot inspect the upload bucket (HTTP {error.response.status_code})."
            ) from None
        except httpx.RequestError:
            raise OSError("Storage credential check could not reach the bucket.") from None
        if bucket["id"] != self.bucket or not bucket["public"]:
            raise ValueError("The designated audio bucket must permit public reads.")

    def put(self, key, payload, mime):
        def transfer():
            # A lost upload response can leave an immutable object behind. Either
            # duplicate response still requires an anonymous read of the exact bytes.
            try:
                uploaded = self.client.post(self.upload + "/" + key, content=payload, headers={
                    **self.headers, "Content-Type": mime, "Cache-Control": "max-age=31536000", "x-upsert": "false",
                })
                if uploaded.status_code not in {200, 201, 400, 409}:
                    raise OSError(f"Storage upload failed with HTTP {uploaded.status_code}")
                with self.client.stream("GET", self.origin + "/" + key) as public:
                    if public.status_code != 200:
                        raise OSError(f"Public audio read failed with HTTP {public.status_code}")
                    offset = 0
                    for chunk in public.iter_bytes(chunk_size=65536):
                        if chunk != payload[offset:offset + len(chunk)]:
                            raise ValueError("Stored object differs from the approved local artifact")
                        offset += len(chunk)
                    if offset != len(payload):
                        raise ValueError("Stored object differs from the approved local artifact")
            except httpx.RequestError:
                raise OSError("Storage connection interrupted") from None

        retry(transfer)


class LocalAudio:
    def put(self, key, payload, mime):
        path = ROOT / "audio" / key
        if path.is_file() and path.read_bytes() == payload:
            return
        atomic_write(path, payload)


def matched_rows(conn, groups, version):
    chapter_versions = {request.chapter: request.revision for rows in groups.values() for request in rows}
    columns = (db.media.c.chapter_id, db.media.c.version_id, db.media.c.source_id, db.media.c.text_hash,
               db.media.c.state, db.media.c.generation_version, db.media.c.storage_key)
    data = conn.execute(select(*columns).join(
        db.chapters, (db.chapters.c.id == db.media.c.chapter_id)
        & (db.chapters.c.published_version == db.media.c.version_id),
    ).where(db.media.c.chapter_id.in_(chapter_versions))).all()
    live = {(r.chapter_id, r.version_id, r.source_id): r for r in data}
    pending = {}
    for key, rows in groups.items():
        matched = []
        for request in rows:
            row = live.get((request.chapter, request.revision, request.id))
            if row is None or row.text_hash != request.text_hash:
                raise ValueError(f"Published source differs for {request.chapter}/{request.id}")
            if row.state == "ready":
                if (row.generation_version, row.storage_key) != (version, f"{ASSET_NAMESPACE}/{key}.mp3"):
                    raise ValueError(f"Will not overwrite existing approved media {request.chapter}/{request.id}")
                continue
            if row.state not in {"pending", "failed"}:
                raise ValueError(f"Media is {row.state} for {request.chapter}/{request.id}")
            matched.append(request)
        if matched:
            pending[key] = matched
    return pending


def attach(engine, bindings):
    statement = text("""
        WITH wanted AS (
            SELECT * FROM jsonb_to_recordset(CAST(:bindings AS jsonb)) AS data(
                wanted_chapter text, wanted_revision text, wanted_id text, wanted_hash text,
                wanted_voice text, recipe text, asset text
            )
        ), updated AS (
            UPDATE english_connection.media AS m
            SET state='ready', locale='en-US', voice=w.wanted_voice,
                generation_version=w.recipe, storage_key=w.asset
            FROM wanted AS w, english_connection.chapter AS c
            WHERE m.chapter_id=w.wanted_chapter AND m.version_id=w.wanted_revision
              AND m.source_id=w.wanted_id AND m.text_hash=w.wanted_hash
              AND m.state IN ('pending', 'failed')
              AND c.id=m.chapter_id AND c.published_version=m.version_id
            RETURNING 1
        )
        SELECT count(*) FROM updated
    """)
    payload = json_bytes(bindings).decode()

    def write():
        try:
            with engine.begin() as conn:
                count = conn.scalar(statement, {"bindings": payload})
                if count != len(bindings):
                    raise ValueError(
                        f"Media changed during publication ({count:,}/{len(bindings):,} matched). "
                        "Re-run publication to recheck the target."
                    )
        except OperationalError as error:
            status = getattr(error.orig, "sqlstate", None)
            raise OSError(f"Database link transaction could not complete (SQLSTATE {status or 'unavailable'}).") from None

    retry(write)


def cached_assets(cache, groups):
    def verify(key):
        item = read_cache(cache, key)
        if item is None:
            raise ValueError(f"Verified local artifact is missing or changed: {key}")
        return item

    with ThreadPoolExecutor(max_workers=8) as workers:
        return dict(zip(groups, workers.map(verify, groups), strict=True))


def object_sizes(assets):
    objects = {}
    for key, item in assets.items():
        base = f"{ASSET_NAMESPACE}/{key}"
        objects[base + ".mp3"] = item["bytes"]
        if item["cues"]:
            objects[base + ".cues.json"] = len(json_bytes(item["cues"]))
    return objects


def hosted_inventory(conn, bucket):
    settings = conn.execute(text("""
        SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id=:bucket
    """), {"bucket": bucket}).one_or_none()
    if not settings or not settings.public:
        raise ValueError("The configured Supabase Storage bucket is missing or private.")
    if settings.allowed_mime_types and not {"audio/mpeg", "application/json"} <= set(settings.allowed_mime_types):
        raise ValueError("The audio bucket must allow audio/mpeg and application/json.")
    objects = dict(conn.execute(text("""
        SELECT name, (metadata ->> 'size')::bigint FROM storage.objects WHERE bucket_id=:bucket
    """), {"bucket": bucket}).tuples().all())
    return settings, objects


def upload_assets(args, destination, assets, before, *, report):
    started = monotonic()
    expected = object_sizes(assets)
    total = len(assets)
    errors = []
    report.update(phase="uploading", uploaded_this_run=0, reused=0, failures=errors)

    def checkpoint():
        completed = report["uploaded_this_run"] + report["reused"]
        report.update(completed=completed, elapsed_seconds=round(monotonic() - started, 1),
                      percent=round(100 * completed / total, 2))
        atomic_write(args.cache / "publish-supabase-progress.json", json_bytes(report))
        print(f"{completed:,}/{total:,} verified | {report['percent']:.2f}% | {len(errors)} failures", flush=True)

    with sqlite3.connect(args.cache / "publish-receipts.sqlite") as receipts:
        receipts.execute("""CREATE TABLE IF NOT EXISTS verified_upload (
            origin TEXT NOT NULL, asset TEXT NOT NULL, signature TEXT NOT NULL, PRIMARY KEY (origin, asset)
        )""")
        existing = dict(receipts.execute("SELECT asset, signature FROM verified_upload WHERE origin=?",
                                         (destination.origin,)))
        pending = []
        for key, item in assets.items():
            audio_key = f"{ASSET_NAMESPACE}/{key}.mp3"
            cue_key = f"{ASSET_NAMESPACE}/{key}.cues.json"
            cues = json_bytes(item["cues"]) if item["cues"] else None
            signature = item["sha256"] + (digest_bytes(cues) if cues else "")
            if (existing.get(key) == signature and before.get(audio_key) == expected[audio_key]
                    and (not cues or before.get(cue_key) == expected[cue_key])):
                report["reused"] += 1
            else:
                pending.append((key, audio_key, cue_key, cues, signature))
        checkpoint()

        def transfer(job):
            key, audio_key, cue_key, cues, signature = job
            payload = asset_path(args.cache, key, "mp3").read_bytes()
            if digest_bytes(payload) != assets[key]["sha256"]:
                raise ValueError("Local MP3 changed after preflight")
            destination.put(audio_key, payload, "audio/mpeg")
            if cues:
                destination.put(cue_key, cues, "application/json")
            return key, signature

        with ThreadPoolExecutor(max_workers=args.upload_workers) as workers:
            futures = {workers.submit(transfer, job): job[0] for job in pending}
            try:
                for future in as_completed(futures):
                    try:
                        key, signature = future.result()
                    except (OSError, ValueError, RuntimeError) as error:
                        errors.append({"key": futures[future], "error": str(error)})
                    else:
                        receipts.execute("INSERT OR REPLACE INTO verified_upload VALUES (?, ?, ?)",
                                         (destination.origin, key, signature))
                        receipts.commit()
                        report["uploaded_this_run"] += 1
                    if (report["uploaded_this_run"] + len(errors)) % 25 == 0:
                        checkpoint()
            except KeyboardInterrupt:
                for future in futures:
                    future.cancel()
                raise
            finally:
                checkpoint()
    if errors:
        raise ValueError("Some uploads failed. Re-run publication to reuse the verified objects.")


def publish(args, groups, version):
    engine = make_engine("EC_AUDIO_DATABASE_URL")
    hosted = args.target == "supabase"
    if not hosted and engine.url.host not in {"127.0.0.1", "::1", "localhost"}:
        raise ValueError("Local audio files require a loopback database. Use shared object storage for hosted media.")
    try:
        with engine.connect() as conn:
            database = conn.scalar(text("SELECT current_database()"))
            if database != os.getenv("EC_AUDIO_CONFIRMED_DATABASE"):
                raise ValueError("EC_AUDIO_CONFIRMED_DATABASE must match the intended database name.")
            if hosted:
                origin, bucket = storage_config()
                project = urlsplit(origin).hostname.split(".")[0]
                if not (engine.url.username.endswith("." + project) or engine.url.host == f"db.{project}.supabase.co"):
                    raise ValueError("The PostgreSQL target and Storage project do not match.")
                settings, before = hosted_inventory(conn, bucket)
            pending = matched_rows(conn, groups, version)

        assets = cached_assets(args.cache, groups)
        expected = object_sizes(assets)
        if hosted and settings.file_size_limit and max(expected.values()) > settings.file_size_limit:
            raise ValueError("An approved asset exceeds the bucket's file-size limit.")
        total_links = sum(map(len, groups.values()))
        pending_links = sum(map(len, pending.values()))
        report = {"phase": "preflight", "mp3_assets": len(assets), "cue_objects": len(expected) - len(assets),
                  "total_bytes": sum(expected.values()), "total_media_requests": total_links,
                  "linked_media_requests": total_links - pending_links}
        if hosted:
            report.update(bucket=origin, existing_objects=len(set(expected) & set(before)))
        atomic_write(args.cache / f"publish-{args.target}-progress.json", json_bytes(report))
        print(json_bytes(report).decode(), flush=True)
        if args.preflight:
            return

        if hosted:
            destination = SupabaseAudio(args.upload_workers)
            try:
                destination.check_access()
                upload_assets(args, destination, assets, before, report=report)
            finally:
                destination.close()
            with engine.connect() as conn:
                _, after = hosted_inventory(conn, bucket)
            missing = [name for name, size in expected.items() if after.get(name) != size]
            if missing:
                raise ValueError(f"Storage inventory verification failed for {len(missing)} objects; first: {missing[0]}")
            report["verified_storage_objects"] = len(expected)
        else:
            destination = LocalAudio()
            for key in pending:
                object_key = f"{ASSET_NAMESPACE}/{key}.mp3"
                destination.put(object_key, asset_path(args.cache, key, "mp3").read_bytes(), "audio/mpeg")
                if assets[key]["cues"]:
                    destination.put(object_key.removesuffix(".mp3") + ".cues.json",
                                    json_bytes(assets[key]["cues"]), "application/json")

        bindings = [{
            "wanted_chapter": request.chapter, "wanted_revision": request.revision,
            "wanted_id": request.id, "wanted_hash": request.text_hash, "wanted_voice": request.clip.voice,
            "recipe": version, "asset": f"{ASSET_NAMESPACE}/{key}.mp3",
        } for key, rows in pending.items() for request in rows]
        if bindings:
            report["phase"] = "linking"
            atomic_write(args.cache / f"publish-{args.target}-progress.json", json_bytes(report))
            print(f"Attaching {len(bindings):,} verified media references.", flush=True)
            attach(engine, bindings)
        with engine.connect() as conn:
            if matched_rows(conn, groups, version):
                raise ValueError("Some active media requests are still unlinked.")
        report.update(phase="complete", linked_media_requests=total_links)
        atomic_write(args.cache / f"publish-{args.target}-progress.json", json_bytes(report))
        atomic_write(args.cache / f"publish-{args.target}-report.json", json_bytes(report))
        print(json_bytes(report).decode(), flush=True)
    finally:
        engine.dispose()
