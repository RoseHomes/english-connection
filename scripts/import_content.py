"""Validate and transactionally import local chapters into a reviewed target."""
import argparse
import json
import os
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError

from backend import db
from backend.config import make_engine
from backend.content import ADAPTER_VERSION, AUDIO_TYPES, STEP_REFS, TEXT_TYPES, Chapter, extras, lesson_steps
from scripts.audit_checks import COLLECTIONS, check_corpus
from scripts.inventory import read_sources

WARNINGS = {"missing_prerequisite", "distinct_checkpoint_definitions", "legacy_reading_mismatch"}
TABLES = {
    "audio_requests": db.media,
    "lessons": db.lessons,
    "vocabulary": db.senses,
    "examples": db.examples,
    "letters": db.letters,
    "dialogues": db.dialogues,
    "readings": db.readings,
    "exercises": db.exercises,
    "review_sets": db.reviews,
    "checkpoints": db.assessments,
}


@dataclass
class SourceFile:
    path: str
    digest: str
    chapter: Chapter
    raw: dict

    @property
    def version(self):
        return sha256(f"{ADAPTER_VERSION}:{self.digest}".encode()).hexdigest()


class ImportConflict(RuntimeError):
    pass


def validate(root):
    sources, errors, warnings = [], [], []
    for path, digest, raw, error in read_sources(root):
        if error:
            errors.append({"file": path, "issue": "invalid_json", "detail": error})
            continue
        try:
            chapter = Chapter.model_validate(raw)
        except ValidationError as failure:
            errors.extend({"file": path, **detail}
                          for detail in failure.errors(include_input=False, include_context=False, include_url=False))
            continue
        sources.append(SourceFile(path, digest, chapter, raw))
        warnings.extend((chapter.id, "unknown_field", field) for field in extras(chapter))
        warnings.extend((chapter.id, "unsupported_exercise", ex.id, ex.type) for ex in chapter.exercises
                        if ex.type not in TEXT_TYPES | AUDIO_TYPES | {"speaking"})
        for lesson in chapter.lessons:
            warnings.extend((chapter.id, "unsupported_step", lesson.id, step["type"])
                            for step in lesson_steps(lesson) if step["type"] not in STEP_REFS)
        actual_counts = {kind: len(raw[kind]) for kind in COLLECTIONS}
        availability = Counter(ex.availability for ex in chapter.exercises)
        actual_counts.update(
            audio_ready=sum(item.status == "ready" for item in chapter.audio_requests),
            exercises_requiring_audio=availability["requires_approved_audio"],
            exercises_without_audio=availability["ready"],
        )
        for kind, count in sorted(actual_counts.items()):
            if raw["counts"][kind] != count:
                warnings.append((chapter.id, "source_count_mismatch", kind, raw["counts"][kind], count))
    if not sources and not errors:
        errors.append({"issue": "no_chapter_files"})
    # Avoid classifying a reference to a malformed file as a curriculum gap.
    if not errors:
        for issue in check_corpus([source.raw for source in sources]):
            (warnings if issue[0] in WARNINGS else errors).append(issue)
    report = {
        "files": len(sources) + len({e.get("file") for e in errors if isinstance(e, dict) and e.get("file")}),
        "chapters": [
            {"id": s.chapter.id, "sequence": s.chapter.sequence, "file": s.path,
             "sha256": s.digest, "version_id": s.version}
            for s in sorted(sources, key=lambda item: item.chapter.sequence)
        ],
        "errors": errors,
        "warnings": warnings,
    }
    return sources, report


def identity_signature(raw):
    """Identity and grading changes require an explicitly approved revision."""
    return {
        "records": {kind: sorted(row["id"] for row in raw[kind]) for kind in COLLECTIONS - {"review_sets"}},
        "activities": {e["id"]: [e.get(field) for field in
                                ("lesson_id", "type", "availability", "prompt", "answer", "options", "grading",
                                 "resource_id", "audio_id", "accepted_answers")] for e in raw["exercises"]},
        "lessons": {lesson["id"]: [lesson["sequence"], lesson["exercise_ids"], [
            (step["type"], next((v for k, v in step.items() if k.endswith("_id")), None))
            for step in lesson.get("steps", [])
        ]] for lesson in raw["lessons"]},
        "checkpoint": raw["checkpoint"],
        "checkpoints": raw["checkpoints"],
    }


def rows_for(source, table, key):
    chapter = source.chapter
    payloads = [item.model_dump(exclude_unset=True) for item in getattr(chapter, key)]
    if table is db.assessments:
        payloads.insert(0, {**chapter.checkpoint.model_dump(), "id": "@aggregate"})
    for index, payload in enumerate(payloads, 1):
        source_id = payload["id"] if table is not db.reviews else f"day:{payload['day']}"
        row = dict(chapter_id=chapter.id, version_id=source.version, position=index,
                   source_id=source_id, payload=payload)
        if table is db.lessons:
            row["position"] = payload["sequence"]
            payload["steps"] = lesson_steps(getattr(chapter, key)[index - 1])
        elif table is db.media:
            row["state"] = "pending" if payload["status"] == "pending_generation" else payload["status"]
            row["text_hash"] = sha256(payload["text_en"].encode()).hexdigest()
            row["storage_key"] = payload.get("storage_key", payload["uri"])
            for field in ("locale", "voice", "generation_version"):
                row[field] = payload.get(field)
        elif table is db.senses:
            row["lexeme_id"] = lexeme_id(payload)
        elif table is db.examples:
            row["vocabulary_id"] = payload.get("vocabulary_id")
        elif table is db.exercises:
            row.update({field: payload.get(field) for field in ("lesson_id", "resource_id", "audio_id")})
        yield row


def lexeme_id(payload):
    return sha256(json.dumps([payload["en"], payload["pos"]]).encode()).hexdigest()


def import_sources(engine, sources, *, publish=False, allow_revision=False, allow_drafts=False):
    """All files are one atomic operation, including publication pointer changes."""
    summary = Counter()
    ordered = sorted(sources, key=lambda item: item.chapter.sequence)
    chapter_ids = [source.chapter.id for source in ordered]
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(357496901361603630)"))
        existing_chapters = {
            row["id"]: row for row in conn.execute(
                select(db.chapters).where(db.chapters.c.id.in_(chapter_ids)),
            ).mappings()
        }
        known_versions = set(conn.execute(
            select(db.versions.c.chapter_id, db.versions.c.version_id)
            .where(db.versions.c.chapter_id.in_(chapter_ids)),
        ).tuples())
        for source in ordered:
            chapter = source.chapter
            existing = existing_chapters.get(chapter.id)
            if existing is None:
                conn.execute(insert(db.chapters).values(id=chapter.id, sequence=chapter.sequence))
            elif existing["sequence"] != chapter.sequence:
                raise ImportConflict(f"{chapter.id}: changing chapter sequence requires a migration")
            active = existing["published_version"] if existing else None
            version_filter = db.versions.c.chapter_id == chapter.id
            already = (chapter.id, source.version) in known_versions
            if not already:
                store_revision(conn, source)
                summary["inserted_versions"] += 1
            else:
                summary["unchanged_versions"] += 1
            if not publish or active == source.version:
                continue
            if chapter.status == "editorial_draft" and not allow_drafts:
                raise ImportConflict(f"{chapter.id}: explicit --allow-drafts is required for editorial drafts")
            if active:
                old = conn.scalar(select(db.versions.c.source_payload).where(
                    version_filter, db.versions.c.version_id == active,
                ))
                if (already or identity_signature(old) != identity_signature(source.raw)) and not allow_revision:
                    raise ImportConflict(f"{chapter.id}: publication requires --allow-revision after review")
            conn.execute(db.chapters.update().where(db.chapters.c.id == chapter.id)
                         .values(published_version=source.version))
            summary["published"] += 1
    return dict(summary)


def store_revision(conn, source):
    chapter = source.chapter
    public_metadata = {
        field: getattr(chapter, field) for field in
        ("title_en", "title_th", "status", "level_target", "objectives_th")
    }
    public_metadata["volume"] = int(chapter.id.split("-")[1][1:])
    conn.execute(insert(db.versions).values(
        chapter_id=chapter.id, version_id=source.version, source_hash=source.digest,
        source_path=source.path, schema_version=chapter.schema_version, adapter_version=ADAPTER_VERSION,
        source_payload=source.raw, public_metadata=public_metadata,
    ))
    lexical_rows = [
        {"id": lexeme_id(word), "spelling": word["en"], "part_of_speech": word["pos"]}
        for word in source.raw["vocabulary"]
    ]
    if lexical_rows:
        conn.execute(insert(db.lexemes).on_conflict_do_nothing(), lexical_rows)
    for key, table in TABLES.items():
        rows = list(rows_for(source, table, key))
        if rows:
            conn.execute(insert(table), rows)
    if chapter.prerequisites:
        conn.execute(insert(db.prerequisites), [
            {"chapter_id": chapter.id, "version_id": source.version, "target_id": target}
            for target in chapter.prerequisites
        ])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--apply", action="store_true", help="Dry run unless explicitly specified")
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--allow-drafts", action="store_true")
    parser.add_argument("--allow-revision", action="store_true")
    args = parser.parse_args()
    sources, report = validate(args.root)
    report["dry_run"] = not args.apply
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{len(sources)} validated chapters, {len(report['errors'])} errors, {len(report['warnings'])} warnings")
    if report["errors"]:
        return 1
    if args.apply:
        try:
            engine = make_engine("IMPORT_DATABASE_URL")
            with engine.connect() as conn:
                target = conn.scalar(text("SELECT current_database()"))
            if target != os.environ.get("EC_CONFIRMED_DATABASE"):
                raise RuntimeError("Inspect the import target and set EC_CONFIRMED_DATABASE to its database name")
            result = import_sources(engine, sources, publish=args.publish,
                                    allow_revision=args.allow_revision, allow_drafts=args.allow_drafts)
        except (RuntimeError, ValueError, SQLAlchemyError) as error:
            print(f"Import failed: {str(error) if isinstance(error, RuntimeError) else type(error).__name__}")
            return 1
        report["import_result"] = result
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
