from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from backend.api import create_app
from backend.config import make_engine
from backend.learning import connect_owner, verified_user


def bookmark():
    return {"id": str(uuid4()), "type": "bookmark", "at": 1, "href": "#/curriculum",
            "title": "บทเรียน", "detail": "", "saved": True}


def test_account_requires_token_and_public_config_excludes_secret_keys(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_secret_test")
    with TestClient(create_app(engine=object())) as client:
        assert client.get("/api/v1/account/config").json() is None
        response = client.get("/api/v1/account/events")
        assert response.status_code == 401
        assert "no-store" in response.headers["cache-control"]
        monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test")
        assert client.get("/api/v1/account/config").json()["key"] == "sb_publishable_test"


def test_account_sync_cursor_retries_and_rls():
    try:
        admin = make_engine("TEST_DATABASE_URL")
        runtime = make_engine("TEST_RUNTIME_DATABASE_URL")
    except RuntimeError:
        pytest.skip("Both isolated PostgreSQL test connections are required")
    alice, bob = uuid4(), uuid4()
    with admin.begin() as conn:
        assert conn.scalar(text("SELECT current_database()")).endswith("_test")
        assert conn.scalar(text("SELECT to_regclass('auth.users') IS NOT NULL"))
        conn.execute(text("INSERT INTO auth.users (id) VALUES (:id)"), [{"id": alice}, {"id": bob}])

    try:
        app = create_app(runtime)
        app.dependency_overrides[verified_user] = lambda: alice
        with TestClient(app) as client:
            path = "/api/v1/account/events"
            first = [bookmark() for _ in range(64)]
            second = [bookmark()]
            assert client.post(path, json={"events": [dict(bookmark(), user_id=str(bob))]}).status_code == 422
            with ThreadPoolExecutor(2) as pool:
                tasks = [pool.submit(client.post, path, json={"events": batch}) for batch in (first, second)]
                assert [task.result().status_code for task in tasks] == [200, 200]
            assert client.post(path, json={"events": first}).status_code == 200
            one = client.get(path).json()
            assert len(one["events"]) == 64 and one["more"]
            two = client.get(path, params={"after": one["cursor"]}).json()
            assert len(two["events"]) == 1 and not two["more"]
            assert {event["id"] for event in one["events"] + two["events"]} == {
                event["id"] for event in first + second
            }
            app.dependency_overrides[verified_user] = lambda: bob
            assert client.get(path).json()["events"] == []
            assert client.post(path, json={"events": second}).status_code == 200

        with runtime.connect() as conn:
            assert conn.scalar(text("SELECT count(*) FROM english_connection.learning_event")) == 0
            connect_owner(conn, alice)
            assert conn.scalar(text("SELECT count(*) FROM english_connection.learning_event")) == 65
            with pytest.raises(ProgrammingError):
                conn.execute(text("""
                    INSERT INTO english_connection.learning_event (user_id, event_id, event)
                    VALUES (:id, gen_random_uuid(), '{}')
                """), {"id": bob})
            conn.rollback()
            assert conn.scalar(text("SELECT count(*) FROM english_connection.learning_event")) == 0
            connect_owner(conn, bob)
            assert conn.scalar(text("SELECT count(*) FROM english_connection.learning_event")) == 1
    finally:
        with admin.begin() as conn:
            conn.execute(text("DELETE FROM auth.users WHERE id IN (:alice, :bob)"), {"alice": alice, "bob": bob})
            assert conn.scalar(text(
                "SELECT count(*) FROM english_connection.learning_event WHERE user_id IN (:alice, :bob)"
            ), {"alice": alice, "bob": bob}) == 0
        runtime.dispose()
        admin.dispose()
