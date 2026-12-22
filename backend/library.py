"""Allowlisted, version-scoped projections for skill discovery."""
import re
from collections import Counter, defaultdict

from sqlalchemy import select

from backend import db
from backend.content import AUDIO_TYPES
from backend.media import audio_target, media_index, media_view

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
def rows(conn, table, chapter, version, *where):
    return conn.execute(
        select(table.c.source_id, table.c.payload)
        .where(table.c.chapter_id == chapter, table.c.version_id == version, *where)
        .order_by(table.c.position)
    )


def fields(data, keys):
    return {key: data[key] for key in keys if key in data}


def dialogue_response_ids(conn, chapter, version, dialogues):
    """Resolve the authored opening and response within their shared lesson."""
    exchanges = {}
    for row in dialogues:
        turns = row.payload["turns"]
        if len(turns) >= 2 and turns[0]["speaker"] != turns[1]["speaker"]:
            exchanges[row.source_id] = (turns[0]["en"], turns[1]["en"])

    exercises = defaultdict(list)
    for row in rows(conn, db.exercises, chapter, version,
                    db.exercises.c.payload["type"].astext == "dialogue_response",
                    db.exercises.c.payload["availability"].astext == "ready"):
        exercise = row.payload
        _, cue, opening = exercise["prompt"].partition("ตอบคู่สนทนา: ")
        if cue:
            exercises[exercise["lesson_id"], opening, exercise["answer"]].append(row.source_id)

    matches = defaultdict(set)
    for row in rows(conn, db.lessons, chapter, version):
        lesson = row.payload
        exercise_ids = set(lesson["exercise_ids"])
        for step in lesson["steps"]:
            dialogue_id = step.get("dialogue_id") if step["type"] == "dialogue_card" else None
            if dialogue_id in exchanges:
                matches[dialogue_id].update(
                    exercise_ids.intersection(exercises.get((row.source_id, *exchanges[dialogue_id]), ()))
                )

    uses = Counter(exercise_id for ids in matches.values() for exercise_id in ids)
    return {dialogue_id: exercise_id for dialogue_id, ids in matches.items() if len(ids) == 1
            for exercise_id in ids if uses[exercise_id] == 1}


def library_rows(conn, chapter, version, kind):
    table, keys = LIBRARY_TABLES[kind]
    media = media_index(conn, chapter, version)
    examples = {}
    if kind == "grammar":
        for row in rows(conn, db.examples, chapter, version):
            aid = row.payload["audio_id"]
            examples[row.source_id] = {
                **fields(row.payload, ("en", "th")),
                **media_view(chapter, version, aid, media.get(aid)),
            }
    items = []
    library = rows(conn, table, chapter, version)
    response_ids = {}
    if kind == "dialogues":
        library = list(library)
        response_ids = dialogue_response_ids(conn, chapter, version, library)
    for row in library:
        data = row.payload
        item = {"id": row.source_id, **fields(data, keys)}
        if kind == "dialogues":
            if row.source_id in response_ids:
                item["response_exercise_id"] = response_ids[row.source_id]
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
            item.update(media_view(chapter, version, data["audio_id"], media.get(data["audio_id"]),
                                   reading_id=row.source_id if kind == "reading" else None))
        if kind == "vocabulary":
            example_id = data["example_audio_id"]
            item["example_audio"] = media_view(chapter, version, example_id, media.get(example_id))
        items.append(item)
    return items


def activity_rows(conn, chapter, version, kind, status):
    media = media_index(conn, chapter, version) if kind == "listening" else {}
    items = []
    for row in rows(conn, db.exercises, chapter, version,
                    db.exercises.c.payload["type"].astext.in_(ACTIVITY_TYPES[kind])):
        aid = row.payload.get("audio_id")
        available = bool(audio_target(version, aid, media.get(aid)))
        items.append({"id": row.source_id, "type": row.payload["type"], "status": status(row.payload, available)})
    return items


def assessment_rows(conn, chapter, version, status):
    media = media_index(conn, chapter, version)
    available = {}
    for row in rows(conn, db.exercises, chapter, version):
        aid = row.payload.get("audio_id")
        playable = bool(audio_target(version, aid, media.get(aid)))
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
