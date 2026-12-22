import json
import subprocess
import sys

import pytest

from backend.api import grade
from backend.content import CompactLesson, StructuredLesson, lesson_steps
from scripts.import_content import validate
from tests.synthetic import chapter, complete


def write(root, data, name="fixture.json"):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf8")
    return path


def test_dry_run_preserves_bytes(tmp_path):
    root = tmp_path / "synthetic"
    path = write(root, complete(chapter()), "nested/example.json")
    original = path.read_bytes()
    report_path = tmp_path / "reports" / "dry-run.json"
    proc = subprocess.run([sys.executable, "-m", "scripts.import_content", "--root", str(root),
                           "--report", str(report_path)], capture_output=True, check=False)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert path.read_bytes() == original
    report = json.loads(report_path.read_text(encoding="utf8"))
    assert report["dry_run"] and report["files"] == 1 and not report["errors"]
    assert report["chapters"][0]["file"] == "nested/example.json"


def test_variants_and_unknown_fields(tmp_path):
    compact = complete(chapter())
    structured = complete(chapter(2, 2))
    lesson = structured["lessons"][0]
    lesson.update(vocabulary_ids=[], example_ids=[], steps=[
        {"type": "explanation", "text_th": "Ordered", "future_field": 123},
        {"type": "future_step"},
    ])
    write(tmp_path, compact, "a.json")
    write(tmp_path, structured, "b.json")
    sources, report = validate(tmp_path)
    assert not report["errors"]
    assert isinstance(sources[0].chapter.lessons[0], CompactLesson)
    assert isinstance(sources[1].chapter.lessons[0], StructuredLesson)
    assert lesson_steps(sources[0].chapter.lessons[0])[0]["type"] == "explanation"
    assert sources[1].raw["lessons"][0]["steps"][0]["future_field"] == 123
    assert any(row[1] == "unknown_field" for row in report["warnings"])
    assert any(row[1] == "unsupported_step" for row in report["warnings"])


def test_missing_prerequisite_and_invalid_reference(tmp_path):
    raw = complete(chapter(2, 2))
    raw["prerequisites"] = ["ec-v99-u01"]
    path = write(tmp_path, raw)
    assert validate(tmp_path)[1]["warnings"][0][0] == "missing_prerequisite"
    raw["prerequisites"].append("not-a-chapter")
    raw["exercises"][1]["audio_id"] = "missing"
    write(tmp_path, raw)
    assert {issue[0] for issue in validate(tmp_path)[1]["errors"]} == {
        "invalid_prerequisite", "broken_reference",
    }
    path.write_text('{"id": 1, "id": 2}', encoding="utf8")
    assert validate(tmp_path)[1]["errors"][0]["issue"] == "invalid_json"


def test_duplicate_ids_and_invalid_records(tmp_path):
    raw = complete(chapter())
    raw["exercises"].append(raw["exercises"][0])
    write(tmp_path, raw)
    assert any(issue[0] == "duplicate_id" for issue in validate(tmp_path)[1]["errors"])
    raw["exercises"][0]["options"] = ["two"]
    write(tmp_path, raw)
    assert validate(tmp_path)[1]["errors"][0]["type"] == "value_error"


@pytest.mark.parametrize(("rule", "reference", "submitted", "result"), [
    ("exact_case_sensitive", "aB", "Ab", "incorrect"),
    ("reference_match_else_review", "Caf\u00e9  noir", "CAFE\u0301 noir", "matches_reference"),
    ("reference_match_else_review", "Good morning.", "Morning!", "self_review"),
    ("self_review", "Example", "Example", "self_review"),
])
def test_grade(rule, reference, submitted, result):
    assert grade({"grading": rule, "answer": reference}, submitted) == result


def test_grade_accepts_editorial_variants_without_guessing_equivalence():
    clock = {"grading": "reference_match_else_review", "answer": "1:15",
             "accepted_answers": ["01:15", "๑:๑๕", "๐๑:๑๕"]}
    for response in ("1:15", "01:15", "๑:๑๕", "๐๑:๑๕"):
        assert grade(clock, response) == "matches_reference"
    assert grade(clock, "1:45") == "self_review"
    form = {"grading": "reference_match_else_review", "answer": "a quarter past one",
            "accepted_answers": ["quarter past one"]}
    assert grade(form, "Quarter past one") == "matches_reference"
    assert grade(form, "quarter to one") == "self_review"

