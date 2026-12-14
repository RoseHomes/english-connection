"""Small synthetic chapter builders. No production curriculum fixtures."""
import json

from backend.content import Chapter
from scripts.import_content import SourceFile


def chapter(unit=1, sequence=1):
    cid = f"ec-v99-u{unit:02}"
    lesson = f"{cid}-lesson"
    activity = f"{cid}-exercise"
    audio = f"{cid}-audio"
    reading = f"{cid}-reading"
    return {
        "id": cid, "schema_version": "2.1.0-chapter", "sequence": sequence,
        "title_en": "Synthetic test", "title_th": "Synthetic test", "level_target": "A1",
        "status": "editorial_draft", "prerequisites": [], "objectives_th": [],
        "letters": [], "vocabulary": [], "examples": [], "dialogues": [],
        "lessons": [{"id": lesson, "sequence": 1, "title_th": "Study", "objective_th": "Practice",
                     "explanation_th": "A short synthetic explanation", "estimated_minutes": 1,
                     "exercise_ids": [activity, f"{activity}-audio"]}],
        "exercises": [
            {"id": activity, "lesson_id": lesson, "type": "choice", "prompt": "Pick one",
             "answer": "one", "options": ["one", "two"], "audio_id": None,
             "explanation_th": "Private feedback", "availability": "ready", "grading": "exact_choice"},
            {"id": f"{activity}-audio", "lesson_id": lesson, "type": "listen_spelling", "prompt": "Listen",
             "answer": "one", "audio_id": audio, "explanation_th": "Hidden audio feedback",
             "availability": "requires_approved_audio", "grading": "reference_match_else_review"},
        ],
        "audio_requests": [{"id": audio, "text_en": "one", "status": "pending_generation",
                            "uri": None, "mode": "word", "speaker_slot": None}],
        "reading": {"id": reading, "en": "Text", "th": "Translation", "audio_id": audio,
                    "questions": [{"en": "Which?", "answer": "Private reading answer"}]},
        "readings": [], "review_plan_days": [], "review_sets": [], "notes_th": [],
        "checkpoint": {"exercise_ids": [activity], "suggested_text_accuracy": 0.8,
                       "certification": False, "audio_scoring": "separate"},
        "checkpoints": [{"id": f"{cid}-checkpoint", "exercise_ids": [activity],
                         "title_th": "Checkpoint", "formative_only": True}],
        "qa": {"status": "synthetic", "language_review": "synthetic",
               "audio_review": "synthetic", "website_integration": "synthetic"},
        "counts": {"letters": 0, "vocabulary": 0, "lessons": 1, "exercises": 2, "dialogues": 0,
                   "audio_requests": 1, "audio_ready": 0, "examples": 0, "readings": 1, "checkpoints": 1,
                   "review_sets": 0, "exercises_without_audio": 1, "exercises_requiring_audio": 1},
    }


def complete(raw):
    raw["readings"] = [raw["reading"]]
    return raw


def source(raw):
    from hashlib import sha256

    complete(raw)
    digest = sha256(json.dumps(raw, sort_keys=True).encode()).hexdigest()
    return SourceFile("synthetic.json", digest, Chapter.model_validate(raw), raw)
