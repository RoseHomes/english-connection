"""Resolve approved media without proxying production audio through Vercel."""
import os
import re
from pathlib import Path
from urllib.parse import quote, urlsplit

from sqlalchemy import select

from backend import db

AUDIO_ROOT = Path(__file__).resolve().parents[1] / "audio"
AUDIO_FORMATS = {"mp3": "audio/mpeg", "ogg": "audio/ogg", "wav": "audio/wav", "m4a": "audio/mp4"}
STORAGE_KEY = re.compile(r"tts-v1/[a-f0-9]{64}\.mp3")


def storage_origin():
    configured = os.getenv("EC_AUDIO_STORE", "").rstrip("/")
    if configured in ("", "local"):
        return configured
    parts = urlsplit(configured)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.query or parts.fragment:
        raise RuntimeError("EC_AUDIO_STORE must be local or an HTTPS public audio bucket URL")
    return configured


def media_index(conn, chapter, version, source_id=None):
    columns = [db.media.c.source_id, db.media.c.state]
    # Legacy and pending installations can continue using the existing restricted grants.
    if storage_origin():
        columns.append(db.media.c.storage_key)
    query = select(*columns).where(db.media.c.chapter_id == chapter, db.media.c.version_id == version)
    if source_id is not None:
        query = query.where(db.media.c.source_id == source_id)
    return {row[0]: tuple(row[1:]) for row in conn.execute(query)}


def media_record(conn, chapter, version, source_id):
    return media_index(conn, chapter, version, source_id).get(source_id, ("unavailable",)) if source_id else (None,)


def audio_file(version, source_id):
    if not source_id or not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", source_id):
        return None
    for extension, mime in AUDIO_FORMATS.items():
        path = AUDIO_ROOT / version / f"{source_id}.{extension}"
        if path.is_file():
            return path, mime
    return None


def audio_target(version, source_id, media, *, cues=False):
    state, *fields = media or (None,)
    if state != "ready":
        return None
    key = fields[0] if fields else None
    origin = storage_origin()
    if key and STORAGE_KEY.fullmatch(key) and origin:
        if cues:
            key = key.removesuffix(".mp3") + ".cues.json"
        if origin != "local":
            return f"{origin}/{key}"
        path = AUDIO_ROOT / key
        if path.is_file():
            return path, "application/json" if cues else "audio/mpeg"
        return None
    return None if cues else audio_file(version, source_id)


def media_view(chapter, version, source_id, media, *, reading_id=None):
    target = audio_target(version, source_id, media)
    state = media[0] if media else None
    response = {"media_state": state if target or state != "ready" else "unavailable"}
    if target:
        response["audio_url"] = f"/api/v1/audio/{chapter}/{quote(source_id, safe='')}?version={version}"
        if reading_id and audio_target(version, source_id, media, cues=True):
            response["audio_cues_url"] = (
                f"/api/v1/chapters/{chapter}/readings/{quote(reading_id, safe='')}/audio-cues?version={version}"
            )
    return response
