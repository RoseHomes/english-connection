"""Allowlisted, version-scoped projections for skill discovery."""
import re
from pathlib import Path
from urllib.parse import quote

from sqlalchemy import select

from backend import db
from backend.content import AUDIO_TYPES

LIBRARY_TABLES = {
    "vocabulary": (db.senses, ("en", "th", "pos", "ipa_us", "example_en", "example_th", "pronunciation_status")),
    "reading": (db.readings, ("en", "th", "title_th")),
    "dialogues": (db.dialogues, ("title_th",)),
    "grammar": (db.lessons, ("title_th", "objective_th", "estimated_minutes")),
}
ACTIVITY_TYPES = {
    "writing": {"word_order", "fill_blank", "translate_th_en", "translation", "translate_dialogue",
                "proofreading", "error_correction", "email_transcription", "open_response", "letter_case",
                "self_explanation", "situation_response", "plural_form", "verb_inflection",
                "number_to_words", "time_to_words"},
    "listening": AUDIO_TYPES,
    "speaking": {"speaking"},
    "dialogue-practice": {"dialogue_response", "translate_dialogue", "situation_response"},
    "reading-practice": {"reading", "reading_comprehension"},
    "vocabulary-practice": {"vocab_recall", "recall_meaning", "recall_word"},
}
AUDIO_ROOT = Path(__file__).resolve().parents[1] / "audio"
AUDIO_FORMATS = {"mp3": "audio/mpeg", "ogg": "audio/ogg", "wav": "audio/wav", "m4a": "audio/mp4"}


def audio_file(version, source_id):
    if not source_id or not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", source_id):
        return None
    for extension, mime in AUDIO_FORMATS.items():
        path = AUDIO_ROOT / version / f"{source_id}.{extension}"
        if path.is_file():
            return path, mime
    return None


def media_view(chapter, version, source_id, state):
    result = {"media_state": state}
    if state == "ready" and audio_file(version, source_id):
        result["audio_url"] = f"/api/v1/audio/{chapter}/{quote(source_id)}?version={version}"
    return result


def rows(conn, table, chapter, version, *where):
    return conn.execute(
        select(table.c.source_id, table.c.payload)
        .where(table.c.chapter_id == chapter, table.c.version_id == version, *where)
        .order_by(table.c.position)
    )


def fields(data, keys):
    return {key: data[key] for key in keys if key in data}


def states(conn, chapter, version):
    return dict(conn.execute(
        select(db.media.c.source_id, db.media.c.state)
        .where(db.media.c.chapter_id == chapter, db.media.c.version_id == version)
    ).tuples().all())


def library_rows(conn, chapter, version, kind):
    table, keys = LIBRARY_TABLES[kind]
    media = states(conn, chapter, version) if kind != "grammar" else {}
    examples = {row.source_id: fields(row.payload, ("en", "th"))
                for row in rows(conn, db.examples, chapter, version)} if kind == "grammar" else {}
    items = []
    for row in rows(conn, table, chapter, version):
        data = row.payload
        item = {"id": row.source_id, **fields(data, keys)}
        if kind == "dialogues":
            item["turns"] = [{**fields(turn, ("en", "th", "speaker")),
                              **media_view(chapter, version, turn.get("audio_id"), media.get(turn.get("audio_id")))}
                             for turn in data["turns"]]
        elif kind == "reading":
            item["questions"] = [q["en"] for q in data["questions"]]
        elif kind == "grammar":
            item["text_th"] = data["explanation_th"]
            example_ids = (step["example_id"] for step in data["steps"] if step["type"] == "example_card")
            item["examples"] = [{"id": eid, **examples[eid]} for eid in example_ids if eid in examples][:3]
            item["practice_index"] = next((i for i, s in enumerate(data["steps"])
                                           if s["type"] == "exercise"), None)
        if data.get("audio_id"):
            item.update(media_view(chapter, version, data["audio_id"], media.get(data["audio_id"], "unavailable")))
        items.append(item)
    return items


def activity_rows(conn, chapter, version, kind, status):
    media = states(conn, chapter, version) if kind == "listening" else {}
    items = []
    for row in rows(conn, db.exercises, chapter, version,
                    db.exercises.c.payload["type"].astext.in_(ACTIVITY_TYPES[kind])):
        aid = row.payload.get("audio_id")
        available = media.get(aid) == "ready" and bool(audio_file(version, aid))
        items.append({"id": row.source_id, "type": row.payload["type"], "status": status(row.payload, available)})
    return items


def assessment_rows(conn, chapter, version, status):
    media = states(conn, chapter, version)
    available = {}
    for row in rows(conn, db.exercises, chapter, version):
        aid = row.payload.get("audio_id")
        playable = media.get(aid) == "ready" and bool(audio_file(version, aid))
        available[row.source_id] = status(row.payload, playable) == "ready"
    return [{
        "id": row.source_id, **fields(row.payload, ("title_th", "formative_only")),
        "size": len(row.payload["exercise_ids"]),
        "ready": sum(available.get(item, False) for item in row.payload["exercise_ids"]),
    } for row in rows(conn, db.assessments, chapter, version)]


def reading_context(conn, chapter, version, activity):
    if activity.get("resource_id"):
        return conn.scalar(select(db.readings.c.payload).where(
            db.readings.c.chapter_id == chapter, db.readings.c.version_id == version,
            db.readings.c.source_id == activity["resource_id"],
        ))
    if activity["type"] != "reading_comprehension":
        return None
    # The source embeds a passage number and the full question. Require both
    # to agree with a published, ordered passage before attaching context.
    match = re.fullmatch(r"บทอ่าน (\d+):\s*(.+)", activity["prompt"], re.S)
    if not match:
        return None
    index = int(match[1]) - 1
    passages = list(rows(conn, db.readings, chapter, version))
    if 0 <= index < len(passages):
        passage = passages[index].payload
        if any(q["en"] == match[2] for q in passage["questions"]):
            return passage
    return None
