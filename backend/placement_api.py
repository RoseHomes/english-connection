"""Private placement sessions using the existing verified account identity."""

import re
from dataclasses import dataclass
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import Field, StrictInt
from sqlalchemy import Integer, and_, false, func, select, text

from backend import db
from backend.learning import Data, bearer, connect_owner, verified_user
from backend.placement import BANK_VERSION, BANKS, DATA, TOTAL, estimate, next_item

COOKIE = "ec_placement"
PAGE_SIZE = 12
table = db.placement_attempts


@dataclass(frozen=True)
class Owner:
    account: UUID | None
    guest: str | None

    def bind(self, conn, *, include_guest=False):
        if self.account is not None:
            connect_owner(conn, self.account)
        if self.guest and (self.account is None or include_guest):
            conn.execute(text("SELECT set_config('english_connection.placement_guest', :guest, true)"),
                         {"guest": self.guest})

    def filter(self):
        if self.account:
            return table.c.user_id == self.account
        return table.c.guest_id == self.guest if self.guest else false()

    def lock(self, conn, *, include_guest=False):
        identities = []
        if self.account:
            identities.append(f"placement:user:{self.account}")
        if self.guest and (self.account is None or include_guest):
            identities.append(f"placement:guest:{self.guest}")
        for identity in sorted(identities):
            conn.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:owner, 0))"), {"owner": identity})


def identify(request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]):
    account = verified_user(credentials) if "authorization" in request.headers else None
    token = request.cookies.get(COOKIE, "")
    guest = sha256(token.encode()).hexdigest() if re.fullmatch(r"[A-Za-z0-9_-]{43}", token) else None
    return Owner(account, guest)


PlacedOwner = Annotated[Owner, Depends(identify)]


class Answer(Data):
    position: Annotated[StrictInt, Field(ge=0, lt=TOTAL)]
    choice: Annotated[StrictInt, Field(ge=0, lt=4)] | None


class StartingChapter(Data):
    chapter: Annotated[str, Field(pattern=r"^ec-v\d{2}-u\d{2}$")] | None


def owned_attempt(conn, owner, attempt_id, *, lock=False):
    owner.bind(conn)
    query = select(table).where(owner.filter(), table.c.id == attempt_id)
    row = conn.execute(query.with_for_update() if lock else query).first()
    if row is None:
        raise HTTPException(404, "Placement attempt unavailable")
    return row


def summary(row):
    result = row.result
    return {"id": row.id, "started_at": row.started_at, "finished_at": row.finished_at,
            "position": len(row.items) - int(result is None), "total": TOTAL,
            "level": result["level"] if result else None, "correct": result["correct"] if result else None}


def summary_query(owner):
    position = func.jsonb_array_length(table.c["items"]) - table.c.finished_at.is_(None).cast(Integer)
    return select(table.c.id, table.c.started_at, table.c.finished_at, position.label("position"),
                  table.c.result["level"].as_string().label("level"),
                  table.c.result["correct"].as_integer().label("correct")).where(owner.filter())


def summary_projection(row):
    return {**row._mapping, "total": TOTAL}


def published_chapter(conn, chapter):
    row = conn.execute(select(db.versions.c.public_metadata)
                       .join(db.chapters, and_(db.chapters.c.id == db.versions.c.chapter_id,
                                               db.chapters.c.published_version == db.versions.c.version_id))
                       .where(db.chapters.c.id == chapter)).first()
    if row:
        return {"id": chapter, "title_th": row.public_metadata["title_th"],
                "title_en": row.public_metadata["title_en"], "level_target": row.public_metadata["level_target"]}
    return None


def public_result(conn, result, chosen):
    prerequisites = []
    seen = set()
    for reference in result["prerequisites"]:
        key = (reference["chapter"], reference["lesson"])
        if key in seen:
            continue
        seen.add(key)
        chapter, lesson = key
        row = conn.execute(select(db.lessons.c.payload, db.versions.c.public_metadata)
                           .join(db.chapters, and_(db.chapters.c.id == db.lessons.c.chapter_id,
                                                   db.chapters.c.published_version == db.lessons.c.version_id))
                           .join(db.versions, and_(db.versions.c.chapter_id == db.chapters.c.id,
                                                   db.versions.c.version_id == db.chapters.c.published_version))
                           .where(db.chapters.c.id == chapter, db.lessons.c.source_id == lesson)).first()
        if row:
            prerequisites.append({**reference, "title_th": row.payload["title_th"],
                                  "chapter_title_th": row.public_metadata["title_th"]})
    return {
        **result, "prerequisites": prerequisites, "recommendation": published_chapter(conn, result["chapter"]),
        "chosen": published_chapter(conn, chosen) if chosen else None,
    }


def view(conn, row):
    attempt = summary(row)
    if row.result is not None:
        return {**attempt, "result": public_result(conn, row.result, row.chosen_chapter)}
    current = row.items[-1]
    question = BANKS[row.bank_version][current["id"]]
    public = {"skill": question.skill, "prompt": question.prompt,
              "choices": [question.choices[i] for i in current["order"]]}
    if question.skill == "listening":
        public["audio_url"] = f"/api/v1/placement/attempts/{row.id}/audio/{attempt['position']}"
    elif question.stimulus:
        public["passage"] = question.stimulus
    return {**attempt, "question": public}


def register_placement(app, connection):
    router = APIRouter(prefix="/api/v1/placement")
    database = Depends(connection)

    @router.get("/history")
    def history(request: Request, response: Response, owner: PlacedOwner, conn=database,
                offset: Annotated[int, Query(ge=0, le=10000)] = 0):
        if not owner.account and not owner.guest:
            response.set_cookie(COOKIE, token_urlsafe(32), max_age=365 * 86400,
                                path="/api/v1/placement", httponly=True, secure=request.url.scheme == "https",
                                samesite="strict")
            return {"active": [], "history": [], "more": False, "guest_available": False}
        owner.bind(conn, include_guest=True)
        rows = summary_query(owner)
        active = conn.execute(rows.where(table.c.finished_at.is_(None))
                              .order_by(table.c.started_at.desc(), table.c.id)).all()
        complete = conn.execute(rows.where(table.c.finished_at.is_not(None))
                                .order_by(table.c.finished_at.desc(), table.c.id)
                                .offset(offset).limit(PAGE_SIZE + 1)).all()
        guest_available = bool(owner.account and owner.guest and conn.scalar(
            select(table.c.id).where(table.c.guest_id == owner.guest).limit(1)))
        return {"active": [summary_projection(row) for row in active],
                "history": [summary_projection(row) for row in complete[:PAGE_SIZE]],
                "more": len(complete) > PAGE_SIZE, "guest_available": guest_available}

    @router.post("/attempts", status_code=201)
    def start(owner: PlacedOwner, conn=database):
        if not owner.account and not owner.guest:
            raise HTTPException(409, "Enable cookies to start a guest placement test")
        owner.bind(conn)
        owner.lock(conn)
        rows = select(table).where(owner.filter()).order_by(table.c.started_at.desc(), table.c.id)
        active = conn.execute(rows.where(table.c.finished_at.is_(None)).limit(1)).first()
        if active:
            return view(conn, active)
        previous = conn.execute(rows.limit(1)).first()
        avoid = previous.items[0]["id"] if previous and previous.bank_version == BANK_VERSION else None
        row = conn.execute(table.insert().values(
            id=uuid4(), user_id=owner.account, guest_id=None if owner.account else owner.guest,
            bank_version=BANK_VERSION, items=[next_item([], BANKS[BANK_VERSION], avoid)],
        ).returning(table)).one()
        conn.commit()
        return view(conn, row)

    @router.get("/attempts/{attempt_id}")
    def resume(attempt_id: UUID, owner: PlacedOwner, conn=database):
        row = owned_attempt(conn, owner, attempt_id)
        data = view(conn, row)
        if row.result is not None:
            previous = conn.execute(summary_query(owner).where(table.c.finished_at < row.finished_at)
                                    .order_by(table.c.finished_at.desc(), table.c.id).limit(1)).first()
            if previous:
                data["previous"] = summary_projection(previous)
        return data

    @router.post("/attempts/{attempt_id}/answer")
    def answer(attempt_id: UUID, body: Answer, owner: PlacedOwner, conn=database):
        row = owned_attempt(conn, owner, attempt_id, lock=True)
        items = row.items
        position = len(items) - int(row.result is None)
        if body.position < position and items[body.position]["response"] == body.choice:
            return view(conn, row)
        if body.position != position or row.result is not None:
            raise HTTPException(409, "This attempt has advanced on another device")
        items[-1]["response"] = body.choice
        bank = BANKS[row.bank_version]
        changes = {"items": items}
        if len(items) == TOTAL:
            changes.update(result=estimate(items, bank), finished_at=func.now())
        else:
            items.append(next_item(items, bank))
        updated = conn.execute(table.update().where(table.c.id == attempt_id).values(**changes)
                               .returning(table)).one()
        conn.commit()
        return view(conn, updated)

    @router.get("/attempts/{attempt_id}/audio/{position}")
    def audio(attempt_id: UUID, position: int, owner: PlacedOwner, conn=database):
        row = owned_attempt(conn, owner, attempt_id)
        if row.result is None and position == len(row.items) - 1:
            question = BANKS[row.bank_version][row.items[-1]["id"]]
            if question.skill == "listening":
                return FileResponse(DATA / "placement-audio" / str(row.bank_version) / f"{question.id}.mp3",
                                    media_type="audio/mpeg")
        raise HTTPException(404, "Placement audio unavailable")

    @router.patch("/attempts/{attempt_id}/starting-chapter")
    def override(attempt_id: UUID, body: StartingChapter, owner: PlacedOwner, conn=database):
        row = owned_attempt(conn, owner, attempt_id, lock=True)
        if row.result is None:
            raise HTTPException(409, "Complete the placement test first")
        if body.chapter and not published_chapter(conn, body.chapter):
            raise HTTPException(404, "Chapter unavailable")
        updated = conn.execute(table.update().where(table.c.id == attempt_id)
                               .values(chosen_chapter=body.chapter).returning(table)).one()
        conn.commit()
        return view(conn, updated)

    @router.post("/import")
    def import_guest(owner: PlacedOwner, conn=database):
        if not owner.account:
            raise HTTPException(401, "Sign in to import your placement history")
        if not owner.guest:
            return {"imported": 0}
        owner.bind(conn, include_guest=True)
        owner.lock(conn, include_guest=True)
        result = conn.execute(table.update().where(table.c.guest_id == owner.guest)
                              .values(guest_id=None, user_id=owner.account))
        conn.commit()
        return {"imported": result.rowcount}

    app.include_router(router)
