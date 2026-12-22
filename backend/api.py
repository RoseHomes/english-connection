"""Public, read-only curriculum and ephemeral server-side answer feedback."""
import json
from contextlib import asynccontextmanager
from functools import cache
from pathlib import Path as FilePath
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Path, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, func, select
from sqlalchemy.exc import SQLAlchemyError

from backend import db
from backend.config import make_engine
from backend.content import AUDIO_TYPES, TEXT_TYPES, normalize_reference
from backend.learning import register_routes
from backend.library import (
    LIBRARY_TABLES,
    activity_rows,
    assessment_rows,
    library_rows,
    reading_context,
)
from backend.media import audio_target, media_index, media_record, media_view
from backend.placement_api import register_placement

REVIEW_INDEX = FilePath(__file__).resolve().parent / "data" / "review-index.json"


@cache
def review_index():
    return json.loads(REVIEW_INDEX.read_text(encoding="utf-8"))

CHAPTER = Annotated[str, Path(pattern=r"^ec-v\d+-u\d+$", max_length=100)]
RESOURCE = Annotated[str, Path(min_length=1, max_length=100)]
VERSION = Annotated[str, Query(pattern=r"^[0-9a-f]{64}$")]
STEP = Annotated[int, Path(ge=0, le=5000)]
STEP_TABLES = {
    "vocabulary_card": (db.senses, "vocabulary_id", ("en", "th", "pos", "ipa_us", "example_en", "example_th", "audio_id", "example_audio_id")),
    "example_card": (db.examples, "example_id", ("en", "th", "audio_id")),
    "reading_card": (db.readings, "reading_id", ("title_th", "en", "th", "audio_id")),
    "dialogue_card": (db.dialogues, "dialogue_id", ("title_th",)),
}


@asynccontextmanager
async def lifespan(app):
    if app.state.engine is None:
        app.state.engine = make_engine(serverless=app.state.serverless)
        try:
            yield
        finally:
            app.state.engine.dispose()
            app.state.engine = None
    else:
        yield


def connection(request: Request):
    with request.app.state.engine.connect() as conn:
        yield conn


Conn = Annotated[Connection, Depends(connection)]


def error_body(status, message):
    return {"error": {"status": status, "message": message}}


def fail(status, message):
    raise HTTPException(status, message)


def scoped(table, chapter, version):
    return (table.c.chapter_id == chapter, table.c.version_id == version)


def project(payload, fields):
    return {field: payload[field] for field in fields if field in payload}


def current(conn, chapter, expected=None):
    row = conn.execute(select(db.chapters.c.published_version, db.versions.c.public_metadata)
                       .join(db.versions, (db.chapters.c.id == db.versions.c.chapter_id)
                             & (db.chapters.c.published_version == db.versions.c.version_id))
                       .where(db.chapters.c.id == chapter)).first()
    if row is None:
        fail(404, "Chapter unavailable")
    if expected is not None and expected != row.published_version:
        fail(409, "Chapter version changed. Reload the chapter.")
    return row


def record(conn, table, chapter, version, source_id):
    payload = conn.scalar(select(table.c.payload).where(*scoped(table, chapter, version),
                                                        table.c.source_id == source_id))
    if payload is None:
        fail(404, "Learning record unavailable")
    return payload


def activity_status(payload, playable=False):
    if payload["type"] == "speaking":
        return "speaking_practice"
    if payload["type"] in AUDIO_TYPES or payload["availability"] == "requires_approved_audio":
        return "ready" if playable and payload["type"] in AUDIO_TYPES else "audio_unavailable"
    if payload["type"] not in TEXT_TYPES:
        return "unsupported"
    return "ready"


def public_activity(conn, chapter, version, payload):
    response = project(payload, ("id", "type", "prompt", "options"))
    aid = payload.get("audio_id")
    response.update(media_view(chapter, version, aid, media_record(conn, chapter, version, aid)))
    if "audio_url" in response:
        response["audio_url"] = f"/api/v1/chapters/{chapter}/activities/{payload['id']}/audio?version={version}"
    response["status"] = activity_status(payload, "audio_url" in response)
    if payload["type"] == "speaking":
        response["speaking_example"] = payload["answer"]
        response["speaking_hint"] = payload["explanation_th"]
    if response["status"] == "ready" and payload["type"] not in AUDIO_TYPES:
        reading = reading_context(conn, chapter, version, payload)
    else:
        reading = None
    if reading:
        response["reading"] = project(reading, ("en", "th", "title_th"))
    return response


def workspace_steps(conn, chapter, version, kind, resource):
    if kind == "lesson":
        return record(conn, db.lessons, chapter, version, resource)["steps"]
    assessment = record(conn, db.assessments, chapter, version, resource)
    return [{"type": "exercise", "exercise_id": eid} for eid in assessment["exercise_ids"]]


def workspace_step(conn, chapter, version, kind, resource, index):
    current(conn, chapter, version)
    steps = workspace_steps(conn, chapter, version, kind, resource)
    if index >= len(steps):
        fail(404, "Study step unavailable")
    return steps[index], len(steps)


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    response: str = Field(min_length=1, max_length=2000)


def grade(payload, response):
    rule = payload["grading"]
    reference = payload["answer"]
    if not response.strip():
        fail(422, "Enter a response")
    if rule == "exact_choice":
        if response not in payload["options"]:
            fail(422, "Select an available choice")
        return "correct" if response == reference else "incorrect"
    if rule == "exact_case_sensitive":
        return "correct" if response.strip() == reference else "incorrect"
    if rule == "reference_match_else_review":
        submitted = normalize_reference(response)
        if any(submitted == normalize_reference(answer) for answer in (reference, *payload.get("accepted_answers", []))):
            return "matches_reference"
    return "self_review"


def study_sections(steps):
    sections = []
    for index, step in enumerate(steps):
        step_type = step["type"]
        if not sections or sections[-1]["type"] != step_type:
            sections.append({"type": step_type, "start": index})
    return sections


def create_app(engine=None, *, serverless=False):
    app = FastAPI(title="English Connection", version="1.0", lifespan=lifespan)
    app.state.engine = engine
    app.state.serverless = serverless
    if not serverless:
        from backend.config import ROOT, load_dotenv

        load_dotenv(ROOT / ".env")
    register_routes(app, connection)
    register_placement(app, connection)

    @app.get("/api/v1/catalog")
    def catalog(conn: Conn):
        totals = (select(db.lessons.c.chapter_id, db.lessons.c.version_id, func.count().label("size"))
                  .group_by(db.lessons.c.chapter_id, db.lessons.c.version_id).subquery())
        rows = conn.execute(
            select(db.chapters.c.id, db.chapters.c.sequence, db.versions.c.public_metadata, totals.c.size)
            .join(db.versions, (db.chapters.c.id == db.versions.c.chapter_id)
                  & (db.chapters.c.published_version == db.versions.c.version_id))
            .outerjoin(totals, (totals.c.chapter_id == db.chapters.c.id)
                       & (totals.c.version_id == db.versions.c.version_id))
            .order_by(db.chapters.c.sequence)
        )
        return [{"id": row.id, "sequence": row.sequence, "lesson_count": row.size or 0,
                 **project(row.public_metadata, ("title_en", "title_th", "status", "level_target", "volume"))}
                for row in rows]

    @app.get("/api/v1/media-status")
    def media_status(conn: Conn):
        rows = conn.execute(
            select(db.media.c.state, func.count()).join(
                db.chapters, (db.chapters.c.id == db.media.c.chapter_id)
                & (db.chapters.c.published_version == db.media.c.version_id))
            .group_by(db.media.c.state)
        )
        return dict(rows.tuples().all())

    @app.get("/api/v1/chapters/{chapter}/library/{kind}")
    def library(chapter: CHAPTER, kind: str, conn: Conn):
        version = current(conn, chapter).published_version
        if kind == "review":
            entry = review_index().get(chapter)
            items = entry["items"] if entry and entry["version"] == version else []
        elif kind == "assessments":
            items = assessment_rows(conn, chapter, version, activity_status)
        elif kind in LIBRARY_TABLES:
            items = library_rows(conn, chapter, version, kind)
        elif kind in ("writing", "listening", "speaking", "dialogue-practice", "reading-practice", "vocabulary-practice"):
            items = activity_rows(conn, chapter, version, kind, activity_status)
        else:
            fail(404, "Library unavailable")
        return {"version": version, "items": items}

    @app.get("/api/v1/chapters/{chapter}/activities/{resource}")
    def get_activity(chapter: CHAPTER, resource: RESOURCE, version: VERSION, conn: Conn):
        current(conn, chapter, version)
        payload = record(conn, db.exercises, chapter, version, resource)
        return public_activity(conn, chapter, version, payload)

    def serve_audio(target, *, private=False):
        if target is None:
            fail(404, "Audio unavailable")
        if isinstance(target, str):
            return RedirectResponse(target, status_code=307, headers={"Cache-Control": "no-store"})
        path, mime = target
        policy = "private, no-cache" if private else "public, max-age=3600"
        return FileResponse(path, media_type=mime, headers={"Cache-Control": policy})

    @app.api_route("/api/v1/audio/{chapter}/{resource}", methods=["GET", "HEAD"])
    def audio(chapter: CHAPTER, resource: RESOURCE, version: VERSION, conn: Conn):
        current(conn, chapter, version)
        return serve_audio(audio_target(version, resource, media_record(conn, chapter, version, resource)))

    @app.api_route("/api/v1/chapters/{chapter}/activities/{resource}/audio", methods=["GET", "HEAD"])
    def activity_audio(chapter: CHAPTER, resource: RESOURCE, version: VERSION, conn: Conn):
        current(conn, chapter, version)
        payload = record(conn, db.exercises, chapter, version, resource)
        aid = payload.get("audio_id")
        return serve_audio(audio_target(version, aid, media_record(conn, chapter, version, aid)), private=True)

    @app.get("/api/v1/chapters/{chapter}/readings/{resource}/audio-cues")
    def reading_cues(chapter: CHAPTER, resource: RESOURCE, version: VERSION, conn: Conn):
        current(conn, chapter, version)
        aid = record(conn, db.readings, chapter, version, resource)["audio_id"]
        return serve_audio(audio_target(version, aid, media_record(conn, chapter, version, aid), cues=True))

    @app.exception_handler(HTTPException)
    async def http_error(_request, exception):
        return JSONResponse(error_body(exception.status_code, exception.detail), status_code=exception.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, _exception):
        return JSONResponse(error_body(422, "Invalid request"), status_code=422)

    @app.exception_handler(SQLAlchemyError)
    async def database_error(_request, _exception):
        return JSONResponse(error_body(503, "Content service unavailable"), status_code=503)

    @app.get("/api/v1/chapters")
    def curriculum(conn: Conn, after: Annotated[int, Query(ge=0)] = 0,
                   limit: Annotated[int, Query(ge=1, le=50)] = 25):
        rows = conn.execute(
            select(db.chapters.c.id, db.chapters.c.sequence, db.versions.c.public_metadata)
            .join(db.versions, (db.chapters.c.id == db.versions.c.chapter_id)
                  & (db.chapters.c.published_version == db.versions.c.version_id))
            .where(db.chapters.c.sequence > after).order_by(db.chapters.c.sequence).limit(limit + 1)
        ).all()
        return {
            "items": [{"id": row.id, "sequence": row.sequence,
                       **project(row.public_metadata, ("title_en", "title_th", "status", "level_target", "volume"))}
                      for row in rows[:limit]],
            "next_after": rows[limit - 1].sequence if len(rows) > limit else None,
        }

    @app.get("/api/v1/chapters/{chapter}")
    def chapter_detail(chapter: CHAPTER, conn: Conn):
        active = current(conn, chapter)
        version = active.published_version

        def summaries(table, fields, step_field):
            rows = conn.execute(select(table.c.source_id, table.c.payload)
                                .where(*scoped(table, chapter, version)).order_by(table.c.position).limit(1000))
            return [{"id": row.source_id, "size": len(row.payload[step_field]),
                     **project(row.payload, fields),
                     **({"sections": study_sections(row.payload["steps"])} if table is db.lessons else {})}
                    for row in rows]

        prereqs = conn.execute(
            select(db.prerequisites.c.target_id, db.chapters.c.published_version)
            .outerjoin(db.chapters, db.chapters.c.id == db.prerequisites.c.target_id)
            .where(*scoped(db.prerequisites, chapter, version)).order_by(db.prerequisites.c.target_id)
        )
        return {
            "id": chapter, "version": version, **active.public_metadata,
            "prerequisites": [{"id": row.target_id, "available": bool(row.published_version)} for row in prereqs],
            "lessons": summaries(db.lessons, ("title_th", "objective_th", "estimated_minutes"), "steps"),
            "checkpoints": summaries(db.assessments, ("title_th", "formative_only"), "exercise_ids"),
        }

    @app.get("/api/v1/chapters/{chapter}/{kind}/{resource}/steps/{index}")
    def get_step(chapter: CHAPTER, kind: Annotated[str, Path(pattern=r"^(lesson|checkpoint)$")],
                 resource: RESOURCE, index: STEP, version: VERSION, conn: Conn):
        step, total = workspace_step(conn, chapter, version, kind, resource, index)
        step_type = step["type"]
        data = {}
        if step_type == "explanation":
            data = project(step, ("text_th",))
        elif step_type == "exercise":
            data = public_activity(conn, chapter, version,
                                   record(conn, db.exercises, chapter, version, step["exercise_id"]))
        elif step_type in STEP_TABLES:
            table, key, fields = STEP_TABLES[step_type]
            payload = record(conn, table, chapter, version, step[key])
            data = project(payload, fields)
            if step_type == "vocabulary_card":
                data["id"] = step[key]
            aid = payload.get("audio_id")
            data.update(media_view(chapter, version, aid, media_record(conn, chapter, version, aid),
                                   reading_id=step[key] if step_type == "reading_card" else None))
            if step_type == "vocabulary_card":
                example_id = payload["example_audio_id"]
                data["example_audio"] = media_view(chapter, version, example_id,
                                                   media_record(conn, chapter, version, example_id))
            if step_type == "dialogue_card":
                media = media_index(conn, chapter, version)
                data["turns"] = [
                    {**project(turn, ("speaker", "en", "th")),
                     **media_view(chapter, version, turn.get("audio_id"), media.get(turn.get("audio_id")))}
                    for turn in payload["turns"]
                ]
            if step_type == "reading_card":
                data["questions"] = [question["en"] for question in payload["questions"]]
        else:
            step_type = "unsupported"
        return {"type": step_type, "index": index, "total": total, "data": data}

    def feedback(conn, chapter, version, exercise, body):
        aid = exercise.get("audio_id")
        playable = bool(audio_target(version, aid, media_record(conn, chapter, version, aid)))
        if activity_status(exercise, playable) != "ready":
            fail(409, "Exercise unavailable")
        result = grade(exercise, body.response)
        return JSONResponse(
            {"result": result, "reference": exercise["answer"], "explanation_th": exercise["explanation_th"]},
            headers={"Cache-Control": "no-store"},
        )

    @app.post("/api/v1/chapters/{chapter}/activities/{resource}/answer")
    def answer_activity(chapter: CHAPTER, resource: RESOURCE, version: VERSION, body: Answer, conn: Conn):
        current(conn, chapter, version)
        return feedback(conn, chapter, version, record(conn, db.exercises, chapter, version, resource), body)

    @app.post("/api/v1/chapters/{chapter}/{kind}/{resource}/steps/{index}/answer")
    def answer(chapter: CHAPTER, kind: Annotated[str, Path(pattern=r"^(lesson|checkpoint)$")],
               resource: RESOURCE, index: STEP, version: VERSION, body: Answer, conn: Conn):
        step, _ = workspace_step(conn, chapter, version, kind, resource, index)
        if step["type"] != "exercise":
            fail(404, "Step does not contain a question")
        exercise = record(conn, db.exercises, chapter, version, step["exercise_id"])
        return feedback(conn, chapter, version, exercise, body)

    return app


app = create_app()
