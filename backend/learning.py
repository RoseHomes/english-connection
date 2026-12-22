"""Account authentication and incremental synchronization of private learning events."""

import json
import os
from time import time
from typing import Annotated, Literal
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener
from urllib.request import Request as URLRequest
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

router = APIRouter(prefix="/api/v1/account")
bearer = HTTPBearer(auto_error=False)
PAGE_SIZE = 64


def account_config():
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not url:
        return None, "missing-supabase-url"
    if not key:
        return None, "missing-publishable-key"
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return None, "invalid-supabase-url"
    local = parts.scheme == "http" and parts.hostname in {"127.0.0.1", "localhost", "::1"}
    if (not parts.hostname or not (parts.scheme == "https" or local)
            or parts.path or parts.query or parts.fragment or parts.username is not None
            or port == 0 or any(character.isspace() for character in url)):
        return None, "invalid-supabase-url"
    # The config endpoint is public. Reject service and secret keys even if misconfigured.
    if not key.startswith("sb_publishable_") or not key.removeprefix("sb_publishable_"):
        return None, "invalid-publishable-key"
    return (url, key), None


def settings():
    config, _ = account_config()
    return config


@router.get("/config")
def public_config(response: Response):
    response.headers["Cache-Control"] = "no-store"
    config, reason = account_config()
    if reason:
        response.headers["X-Account-Config-Status"] = reason
    return {"url": config[0], "key": config[1]} if config else None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verified_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> UUID:
    if not credentials or len(credentials.credentials) > 8192:
        raise HTTPException(401, "Sign in to sync your learning")
    config = settings()
    if not config:
        raise HTTPException(503, "Account service is unavailable")
    url, key = config
    request = URLRequest(f"{url}/auth/v1/user", headers={
        "apikey": key, "Authorization": f"Bearer {credentials.credentials}",
    })
    try:
        with build_opener(NoRedirect()).open(request, timeout=5) as response:
            user = json.loads(response.read(65536))
            if user.get("role") != "authenticated" or not user.get("email_confirmed_at"):
                raise HTTPException(403, "Confirm your email to sync your learning")
            return UUID(user["id"])
    except HTTPError as error:
        if error.code in (400, 401, 403, 404):
            raise HTTPException(401, "Sign in again to sync your learning") from None
        raise HTTPException(503, "Account service is unavailable") from None
    except (URLError, OSError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(503, "Account service is unavailable") from None


class Data(BaseModel):
    model_config = ConfigDict(extra="forbid")


Chapter = Annotated[str, Field(pattern=r"^ec-v\d+-u\d+$", max_length=100)]
Version = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Resource = Annotated[str, Field(min_length=1, max_length=100)]
Label = Annotated[str, Field(max_length=12000)]
Position = Annotated[int, Field(ge=0, le=5000)]
Href = Annotated[str, Field(pattern=r"^#/[^\s\x00-\x1f]*$", max_length=1000)]
Timestamp = Annotated[int, Field(ge=0, le=253402300799999)]


class Resume(Data):
    chapter: Chapter
    version: Version
    kind: Literal["lesson", "checkpoint"]
    id: Resource
    index: Position
    title: Label


class ExerciseIdentity(Data):
    chapter: Chapter
    version: Version
    id: Resource


class Event(Data):
    id: UUID
    at: Timestamp


class Study(Event):
    type: Literal["study"]
    key: Annotated[str, Field(min_length=1, max_length=300)]
    seen: list[Position] = Field(max_length=5001)
    done: bool
    resume: Resume | None = None


class ResumeEvent(Event):
    type: Literal["resume"]
    resume: Resume


class Bookmark(Event):
    type: Literal["bookmark"]
    href: Href
    title: Label
    detail: Label
    saved: bool


class Attempt(Event):
    type: Literal["attempt"]
    key: Annotated[str, Field(min_length=1, max_length=300)]
    href: Href
    title: Label
    result: Literal["correct", "incorrect", "matches_reference", "self_review"]
    exercise: ExerciseIdentity | None = None


class Rating(Event):
    type: Literal["rating"]
    href: Href
    rating: Literal["again", "hard", "good", "easy"]
    previous: UUID | None = None


LearningEvent = Annotated[Study | ResumeEvent | Bookmark | Attempt | Rating, Field(discriminator="type")]


class Batch(Data):
    events: list[LearningEvent] = Field(min_length=1, max_length=PAGE_SIZE)


def connect_owner(conn, user_id):
    # SET LOCAL semantics are necessary through the Vercel transaction pooler.
    conn.execute(text("SELECT set_config('english_connection.user_id', :owner, true)"), {"owner": str(user_id)})


def register_routes(app, connection):
    from fastapi import Request

    app.include_router(router)
    owner = Depends(verified_user)
    database = Depends(connection)

    @app.middleware("http")
    async def private_cache_control(request: Request, call_next):
        response = await call_next(request)
        if request.url.path.startswith(("/api/v1/account/", "/api/v1/placement/")):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @app.get("/api/v1/account/events")
    def read_events(after: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0, user_id=owner, conn=database):
        connect_owner(conn, user_id)
        rows = conn.execute(text("""
            SELECT cursor, event FROM english_connection.learning_event
            WHERE user_id = :owner AND cursor > :after ORDER BY cursor LIMIT :limit
        """), {"owner": user_id, "after": after, "limit": PAGE_SIZE + 1}).all()
        page = rows[:PAGE_SIZE]
        return {"events": [row.event for row in page], "cursor": str(page[-1].cursor if page else after),
                "more": len(rows) > PAGE_SIZE}

    @app.post("/api/v1/account/events")
    def write_events(body: Batch, user_id=owner, conn=database):
        connect_owner(conn, user_id)
        # Serialize writes for this account so a later cursor cannot commit ahead of an earlier one.
        conn.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:owner, 0))"), {"owner": str(user_id)})
        now = int(time() * 1000)
        rows = []
        for item in body.events:
            event = item.model_dump(mode="json")
            event["at"] = min(event["at"], now)
            rows.append({"owner": user_id, "id": item.id, "event": json.dumps(event, ensure_ascii=False)})
        conn.execute(text("""
            INSERT INTO english_connection.learning_event (user_id, event_id, event)
            VALUES (:owner, :id, CAST(:event AS jsonb))
            ON CONFLICT (user_id, event_id) DO NOTHING
        """), rows)
        conn.commit()
        return {"accepted": [str(item.id) for item in body.events]}
