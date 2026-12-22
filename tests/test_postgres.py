"""Real PostgreSQL tests using a separate empty database, never the learning database."""
import os
import wave
from copy import deepcopy
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from backend import db, media
from backend.api import create_app
from backend.config import make_engine
from scripts.import_content import ImportConflict, import_sources
from tests.synthetic import chapter, source


@pytest.fixture(scope="module")
def engine():
    if not os.environ.get("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL is required for PostgreSQL tests")
    engine = make_engine("TEST_DATABASE_URL")
    with engine.connect() as conn:
        name = conn.scalar(text("SELECT current_database()"))
        if not name.endswith("_test"):
            pytest.fail("TEST_DATABASE_URL must point to a separate database ending in _test")
        assert conn.scalar(text("SELECT version_num FROM english_connection.alembic_version")) == "0004_placement_attempt"
    yield engine
    engine.dispose()


@pytest.fixture
def seed(engine):
    n = uuid4().int % 100_000_000
    return chapter(n, n * 8 + 1)


def publish(engine, *sources, **options):
    return import_sources(engine, sources, publish=True, allow_drafts=True, **options)


def test_atomicity_idempotence_and_version_history(engine, seed):
    initial = source(seed)
    assert publish(engine, initial) == {"inserted_versions": 1, "published": 1}
    assert publish(engine, initial) == {"unchanged_versions": 1}
    revised_raw = deepcopy(seed)
    revised_raw["exercises"][0]["answer"] = "two"
    revised = source(revised_raw)
    with pytest.raises(ImportConflict):
        publish(engine, revised)
    with engine.connect() as conn:
        assert conn.scalar(select(db.chapters.c.published_version).where(db.chapters.c.id == initial.chapter.id)) == initial.version
        assert conn.scalar(select(db.versions.c.version_id).where(db.versions.c.version_id == revised.version)) is None
    assert publish(engine, revised, allow_revision=True)["published"] == 1
    fresh = source(chapter(initial.chapter.sequence + 4, initial.chapter.sequence + 1))
    conflict = source(chapter(initial.chapter.sequence + 5, initial.chapter.sequence + 1))
    with pytest.raises(IntegrityError):
        publish(engine, fresh, conflict)
    with engine.connect() as conn:
        assert conn.scalar(select(db.chapters.c.id).where(db.chapters.c.id == fresh.chapter.id)) is None
        assert conn.scalar(select(db.versions.c.version_id).where(db.versions.c.version_id == initial.version)) == initial.version


def test_publication_boundary_and_answer_contract(engine, seed):
    item = source(seed)
    import_sources(engine, [item])
    with TestClient(create_app(engine)) as client:
        prefix = f"/api/v1/chapters/{item.chapter.id}"
        assert client.get(prefix).status_code == 404
        publish(engine, item)
        assert client.get(prefix).status_code == 200
        catalog = client.get("/api/v1/catalog").json()
        assert next(item for item in catalog if item["id"] == seed["id"])["lesson_count"] == 1
        public_reading = client.get(prefix + "/library/reading").json()["items"][0]
        assert public_reading["questions"] == ["Which?"]
        assert "Private reading answer" not in str(public_reading)
        assert client.get("/api/v1/chapters?limit=100").status_code == 422
        version = f"?version={item.version}"
        checkpoint = prefix + "/checkpoint/@aggregate/steps/0"
        exercise = client.get(checkpoint + version).json()
        assert exercise["data"]["options"] == ["one", "two"]
        assert "answer" not in exercise["data"]
        assert "Private feedback" not in str(exercise)
        answer = client.post(checkpoint + "/answer" + version, json={"response": "two"})
        assert answer.json()["result"] == "incorrect"
        assert answer.headers["cache-control"] == "no-store"
        assert client.post(checkpoint + "/answer" + version, json={"response": "three"}).status_code == 422
        lesson = prefix + f"/lesson/{seed['lessons'][0]['id']}/steps/2"
        assert client.get(lesson + version).json()["data"]["media_state"] == "pending"
        unavailable = client.post(lesson + "/answer" + version, json={"response": "one"})
        assert unavailable.status_code == 409 and "reference" not in unavailable.json()
        assert client.get(checkpoint + "?version=" + "0" * 64).status_code == 409
        assert client.get(prefix + "/lesson/someone-elses-lesson/steps/0" + version).status_code == 404


def test_approved_audio_requires_both_ready_state_and_file(engine, seed, tmp_path, monkeypatch):
    source_audio = seed["audio_requests"][0]
    source_audio.update(status="ready", uri="synthetic.wav")
    seed["counts"]["audio_ready"] = 1
    item = source(seed)
    publish(engine, item)
    monkeypatch.setattr(media, "AUDIO_ROOT", tmp_path)
    prefix = f"/api/v1/chapters/{item.chapter.id}"
    query = f"?version={item.version}"
    exercise = prefix + "/activities/" + seed["exercises"][1]["id"]
    audio_endpoint = exercise + "/audio" + query
    with TestClient(create_app(engine)) as client:
        assert client.get(exercise + query).json()["status"] == "audio_unavailable"
        assert client.get(audio_endpoint).status_code == 404
        folder = tmp_path / item.version
        folder.mkdir()
        with wave.open(str(folder / (source_audio["id"] + ".wav")), "wb") as fixture:
            fixture.setparams((1, 1, 8000, 0, "NONE", "not compressed"))
            fixture.writeframes(bytes([128]) * 800)
        activity = client.get(exercise + query).json()
        assert activity["status"] == "ready"
        assert activity["audio_url"] == audio_endpoint
        assert "answer" not in activity and "text_en" not in activity
        assert client.get(audio_endpoint, headers={"Range": "bytes=0-15"}).status_code == 206
        answer = client.post(exercise + "/answer" + query, json={"response": "one"})
        assert answer.json()["result"] == "matches_reference"


def test_managed_audio_publication_and_serverless_redirect(engine, seed, monkeypatch):
    from scripts.audio_recipes import Clip, Request, digest_bytes
    from scripts.publish_audio import attach, matched_rows

    item = source(seed)
    publish(engine, item)
    audio = seed["audio_requests"][0]
    key, recipe = "a" * 64, "fixture-recipe"
    object_key = f"tts-v1/{key}.mp3"
    request = Request(item.chapter.id, item.version, audio["id"], digest_bytes(audio["text_en"].encode()),
                      audio["mode"], Clip("af_heart", (audio["text_en"],)))
    groups = {key: [request]}
    with engine.connect() as connection:
        assert matched_rows(connection, groups, recipe) == groups
    attach(engine, [{
        "wanted_chapter": item.chapter.id, "wanted_revision": item.version, "wanted_id": request.id,
        "wanted_hash": request.text_hash, "wanted_voice": request.clip.voice, "recipe": recipe, "asset": object_key,
    }])
    with engine.connect() as connection:
        assert matched_rows(connection, groups, recipe) == {}
    bucket = "https://example.supabase.co/storage/v1/object/public/curriculum-audio"
    monkeypatch.setenv("EC_AUDIO_STORE", bucket)
    prefix = f"/api/v1/chapters/{item.chapter.id}/activities/{seed['exercises'][1]['id']}"
    query = f"?version={item.version}"
    with TestClient(create_app(engine, serverless=True), follow_redirects=False) as client:
        activity = client.get(prefix + query).json()
        assert activity["status"] == "ready"
        assert "reading" not in activity and "answer" not in activity and "audio_cues_url" not in activity
        response = client.get(prefix + "/audio" + query, headers={"Range": "bytes=0-15"})
        assert response.status_code == 307 and response.headers["location"] == f"{bucket}/{object_key}"
        assert not response.content
        assert client.get(prefix + "/audio?version=" + "0" * 64).status_code == 409
        answer = client.post(prefix + "/answer" + query, json={"response": "one"})
        assert answer.json()["result"] == "matches_reference"


def test_db_public_role_has_no_schema_privileges(engine):
    with engine.connect() as conn:
        assert not conn.scalar(text("""
            SELECT EXISTS (SELECT FROM pg_namespace n,
                           LATERAL aclexplode(n.nspacl) acl
                           WHERE n.nspname = 'english_connection' AND acl.grantee = 0)
        """))

def test_runtime_role_cannot_read_archival_tables_or_write(engine):
    from sqlalchemy.exc import ProgrammingError

    if not os.environ.get("TEST_RUNTIME_DATABASE_URL"):
        pytest.skip("TEST_RUNTIME_DATABASE_URL is required for runtime role checks")
    runtime = make_engine("TEST_RUNTIME_DATABASE_URL")
    try:
        with engine.connect() as owner, runtime.connect() as restricted:
            assert owner.scalar(text("SELECT current_database()")) == restricted.scalar(text("SELECT current_database()"))
            roles = restricted.execute(text("""
                SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user
            """)).one()
            assert roles == (False, False)
        with TestClient(create_app(runtime)) as client:
            assert client.get("/api/v1/chapters").status_code == 200
        for sql in (
            "SELECT source_payload FROM english_connection.chapter_version LIMIT 1",
            "SELECT * FROM english_connection.review_set LIMIT 1",
            "UPDATE english_connection.chapter SET published_version = NULL WHERE false",
        ):
            with runtime.connect() as conn, pytest.raises(ProgrammingError):
                conn.execute(text(sql))
    finally:
        runtime.dispose()
