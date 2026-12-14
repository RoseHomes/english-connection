"""Corpus-wide checks shared by the inventory and importer."""
import re
from collections import Counter, defaultdict

COLLECTIONS = {
    "letters", "vocabulary", "lessons", "dialogues", "examples", "readings",
    "exercises", "checkpoints", "review_sets", "audio_requests",
}
REFERENCE_FIELDS = {
    "example_word_id": "vocabulary", "vocabulary_id": "vocabulary",
    "vocabulary_ids": "vocabulary", "audio_id": "audio_requests",
    "example_audio_id": "audio_requests", "spelling_audio_id": "audio_requests",
    "exercise_id": "exercises", "exercise_ids": "exercises", "lesson_id": "lessons",
    "example_id": "examples", "example_ids": "examples", "reading_id": "readings",
    "resource_id": "readings", "dialogue_id": "dialogues",
}
CHAPTER_ID = re.compile(r"ec-v(\d+)-u(\d+)")


def references(record, path=""):
    if isinstance(record, dict):
        for field, value in record.items():
            location = f"{path}/{field}"
            if field in REFERENCE_FIELDS and value is not None:
                items = value if isinstance(value, list) else [value]
                for item in items:
                    yield location, REFERENCE_FIELDS[field], item
            yield from references(value, location)
    elif isinstance(record, list):
        for index, item in enumerate(record):
            yield from references(item, f"{path}/{index}")


def check_corpus(chapters):
    issues = []
    ids = {d["id"]: d for d in chapters}
    records = defaultdict(dict)
    for d in chapters:
        for kind in sorted(COLLECTIONS - {"review_sets"}):
            for item in d[kind]:
                item_id = item["id"]
                if item_id in records[kind]:
                    issues.append(("duplicate_id", d["id"], kind, item_id))
                records[kind][item_id] = d["id"]
    for field in ("id", "sequence"):
        for value, count in Counter(d[field] for d in chapters).items():
            if count > 1:
                issues.append(("duplicate_chapter_" + field, value))
    for d in chapters:
        cid = d["id"]
        if not CHAPTER_ID.fullmatch(cid):
            issues.append(("invalid_chapter_id", cid))
        if len(set(d["prerequisites"])) != len(d["prerequisites"]):
            issues.append(("duplicate_prerequisite", cid))
        for prereq in d["prerequisites"]:
            if not CHAPTER_ID.fullmatch(prereq):
                issues.append(("invalid_prerequisite", cid, prereq))
            elif prereq not in ids:
                issues.append(("missing_prerequisite", cid, prereq))
            elif ids[prereq]["sequence"] >= d["sequence"]:
                issues.append(("nonpreceding_prerequisite", cid, prereq))
        for path, kind, target in references(d):
            if target not in records[kind]:
                issues.append(("broken_reference", cid, path, target))
            elif records[kind][target] != cid:
                # This edition stores all non-prerequisite references within a chapter.
                issues.append(("cross_chapter_record_reference", cid, path, target))
        for key, rows in (("lesson_sequence", [r["sequence"] for r in d["lessons"]]),
                          ("review_day", [r["day"] for r in d["review_sets"]])):
            for value, count in Counter(rows).items():
                if count > 1:
                    issues.append(("duplicate_" + key, cid, value))
        if d["readings"] and d["reading"] != d["readings"][0]:
            issues.append(("legacy_reading_mismatch", cid))
        if d["checkpoints"] and d["checkpoint"]["exercise_ids"] != d["checkpoints"][0]["exercise_ids"]:
            issues.append(("distinct_checkpoint_definitions", cid))
        exercise_by_id = {e["id"]: e for e in d["exercises"]}
        listed = set()
        for lesson in d["lessons"]:
            for eid in lesson["exercise_ids"]:
                listed.add(eid)
                if eid in exercise_by_id and exercise_by_id[eid]["lesson_id"] != lesson["id"]:
                    issues.append(("lesson_owner_mismatch", cid, lesson["id"], eid))
        for eid in exercise_by_id.keys() - listed:
            issues.append(("unlisted_exercise", cid, eid))
    return issues
