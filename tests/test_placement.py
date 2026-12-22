import json
import os
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import text

from backend.api import create_app
from backend.config import make_engine
from backend.placement import BANKS, DATA, LEVELS, SKILLS, TOTAL, estimate, next_item

BANK = BANKS[1]
BASE = "/api/v1/placement"


def simulate(choose):
    items = []
    for position in range(TOTAL):
        item = next_item(items, BANK)
        choice = choose(BANK[item["id"]], position)
        item["response"] = item["order"].index(choice) if choice is not None else None
        items.append(item)
    return items, estimate(items, BANK)


@pytest.mark.parametrize("level, chapter", list(zip(LEVELS, ("01", "03", "04", "06"), strict=True)))
def test_placement_for_level_profiles(level, chapter):
    cutoff = LEVELS.index(level)
    items, result = simulate(lambda question, _: 0 if question.level <= cutoff else 1)
    assert result["level"] == level
    assert result["chapter"] == f"ec-v{chapter}-u01"
    assert len({item["id"] for item in items}) == TOTAL
    for skill in SKILLS:
        assert result["skills"][skill]["band"] == cutoff
        asked = [BANK[item["id"]].level for item in items if BANK[item["id"]].skill == skill]
        assert asked[:2] == [0, 0]
        assert max(asked) == min(cutoff + 1, 3)
        assert all(abs(left - right) <= 1 for left, right in zip(asked, asked[1:]))


def test_placement_with_inconsistent_and_skipped_answers():
    _, inconsistent = simulate(lambda question, position: 0 if position % 8 < 4 else 1)
    assert inconsistent["level"] == "A1" and inconsistent["foundation"]
    _, mixed = simulate(lambda question, _: 1 if question.skill == "grammar" and question.level > 0 else 0)
    assert mixed["level"] == "A2"
    assert mixed["skills"]["grammar"]["band"] == 0
    assert [lesson["skill"] for lesson in mixed["prerequisites"]] == ["grammar"]
    _, omitted = simulate(lambda question, _: None if question.skill == "listening" else 0)
    assert omitted["level"] is None and omitted["answered"] == 30
    assert omitted["skills"]["listening"]["correct"] == 0
    _, skipped = simulate(lambda *_: None)
    assert skipped["level"] is None and skipped["answered"] == skipped["correct"] == 0


def test_bank_retake_changes_first_item_and_no_duplicate_prompts():
    assert Counter(question.level for question in BANK.values()) == {0: 40, 1: 32, 2: 24, 3: 24}
    prompts = {(q.skill, q.prompt, q.stimulus) for q in BANK.values()}
    assert len(prompts) == len(BANK)
    choice = next_item([], BANK)
    for _ in range(20):
        assert next_item([], BANK, choice["id"])["id"] != choice["id"]
    for question in BANK.values():
        if question.skill == "listening":
            audio = DATA / "placement-audio" / "1" / f"{question.id}.mp3"
            assert audio.stat().st_size > 1000


def test_bank_curriculum_mappings_and_inventory():
    paths = list(Path("docs/chapter").rglob("*.json"))
    if not paths:
        pytest.skip("Requires the private curriculum sources")
    chapters = {d["id"]: d for path in paths if (d := json.loads(path.read_bytes()))}
    assert len(chapters) == 132
    assert [sum(len(c[key]) for c in chapters.values()) for key in ("lessons", "exercises", "audio_requests")] == [
        1587, 27528, 15270,
    ]
    for question in BANK.values():
        chapter = chapters[question.chapter]
        assert LEVELS[question.level] in chapter["level_target"].split("–")
        assert question.lesson in {lesson["id"] for lesson in chapter["lessons"]}
        if question.stimulus.startswith("@"):
            assert question.stimulus[1:] in {clip["id"] for clip in chapter["audio_requests"]}


@pytest.fixture
def placement_clients(monkeypatch):
    if not all(os.getenv(name) for name in ("TEST_DATABASE_URL", "TEST_RUNTIME_DATABASE_URL")):
        pytest.skip("Requires migrated, isolated PostgreSQL and the restricted test runtime role")
    admin, runtime = make_engine("TEST_DATABASE_URL"), make_engine("TEST_RUNTIME_DATABASE_URL")
    users = {str(uuid4()): uuid4() for _ in range(2)}
    role_check = text("SELECT current_database(), current_user")
    with admin.begin() as conn, runtime.connect() as restricted:
        name, _ = conn.execute(role_check).one()
        test_name, role = restricted.execute(role_check).one()
        assert name == test_name and name.endswith("_test") and role == "ec_runtime"
        if not conn.scalar(text("SELECT to_regclass('auth.users')")):
            pytest.skip("Requires the isolated Auth schema")
        for user in users.values():
            conn.execute(text("INSERT INTO auth.users(id) VALUES (:id)"), {"id": user})

    def verify(credentials):
        if credentials and credentials.credentials in users:
            return users[credentials.credentials]
        raise HTTPException(401, "Invalid identity")

    monkeypatch.setattr("backend.placement_api.verified_user", verify)
    app = create_app(runtime)
    headers = [{"Authorization": f"Bearer {token}"} for token in users]
    with TestClient(app) as guest, TestClient(app) as stranger, TestClient(app) as other_device:
        yield guest, stranger, other_device, headers
    runtime.dispose()
    admin.dispose()


def test_placement_private_and_idempotent_api(placement_clients):
    guest, stranger, device, (owner, other) = placement_clients
    assert guest.post(BASE + "/attempts").status_code == 409
    assert guest.get(BASE + "/history").headers["cache-control"] == "private, no-store"
    created = guest.post(BASE + "/attempts")
    assert created.status_code == 201
    view = created.json()
    attempt = BASE + "/attempts/" + view["id"]
    assert guest.post(BASE + "/attempts").json() == view
    assert set(view["question"]) == {"skill", "prompt", "choices"}
    assert stranger.get(attempt).status_code == 404
    assert guest.get(attempt, headers=other).status_code == 404
    assert guest.get(attempt, headers={"Authorization": "Bearer bad"}).status_code == 401
    assert stranger.post(attempt + "/answer", json={"position": 0, "choice": 0}).status_code == 404
    assert guest.post(attempt + "/answer", json={"position": 0, "choice": True}).status_code == 422
    assert guest.post(attempt + "/answer", json={"position": 0, "choice": 0, "correct": True}).status_code == 422
    assert guest.get(BASE + "/history", headers=owner).json()["guest_available"]
    assert guest.post(BASE + "/import").status_code == 401
    assert guest.post(BASE + "/import", headers=owner).json() == {"imported": 1}
    assert guest.post(BASE + "/import", headers=owner).json() == {"imported": 0}
    assert guest.get(attempt).status_code == 404
    assert device.get(attempt, headers=owner).json() == view

    for position in range(TOTAL):
        question = view["question"]
        assert not {"id", "answer", "reference", "level"} & question.keys()
        bank_item = next(q for q in BANK.values() if q.prompt == question["prompt"]
                         and set(q.choices) == set(question["choices"]) and q.skill == question["skill"])
        if "audio_url" in question:
            path = question["audio_url"]
            audio = device.get(path, headers=owner | {"Range": "bytes=0-15"})
            assert audio.status_code == 206 and audio.headers["content-type"] == "audio/mpeg"
            assert device.get(path, headers=other).status_code == 404
        choice = question["choices"].index(bank_item.choices[0])
        body = {"position": position, "choice": choice}
        response = device.post(attempt + "/answer", json=body, headers=owner)
        assert response.status_code == 200
        view = response.json()
        assert device.post(attempt + "/answer", json=body, headers=owner).json() == view
        body["choice"] = None
        assert device.post(attempt + "/answer", json=body, headers=owner).status_code == 409
        if "audio_url" in question:
            assert device.get(question["audio_url"], headers=owner).status_code == 404
    assert view["result"]["level"] == "B2" and view["result"]["correct"] == TOTAL
    assert device.get(BASE + "/history", headers=owner).json()["history"][0]["id"] == view["id"]
    assert device.get(BASE + "/history", headers=other).json()["history"] == []
    assert device.patch(attempt + "/starting-chapter", json={"chapter": "ec-v99-u99"}, headers=owner).status_code == 404
    first = created.json()["question"]["prompt"]
    assert device.post(BASE + "/attempts", headers=owner).json()["question"]["prompt"] != first


def test_placement_concurrent_start_and_answer(placement_clients):
    _, _, device, (owner, _) = placement_clients
    with ThreadPoolExecutor(max_workers=2) as pool:
        starts = list(pool.map(lambda _: device.post(BASE + "/attempts", headers=owner), range(2)))
        assert all(response.status_code == 201 for response in starts)
        assert starts[0].json() == starts[1].json()
        route = BASE + "/attempts/" + starts[0].json()["id"]

        def submit(choice):
            return device.post(route + "/answer", headers=owner, json={"position": 0, "choice": choice})

        answers = list(pool.map(submit, [0, 1]))
    assert sorted(response.status_code for response in answers) == [200, 409]
    assert device.get(route, headers=owner).json()["position"] == 1
