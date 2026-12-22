"""Validated source contracts and adapters for the observed chapter edition."""
import unicodedata
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, model_validator

SOURCE_VERSION = "2.1.0-chapter"
ADAPTER_VERSION = 1
TEXT_TYPES = frozenset("""
choice letter_case vocab_recall open_response reading error_correction email_transcription
fill_blank translation recall_meaning recall_word translate_th_en dialogue_response
reading_comprehension translate_dialogue self_explanation situation_response word_order
plural_form number_to_words verb_inflection time_to_words proofreading
""".split())
AUDIO_TYPES = frozenset("""
listening_letter spelling_dictation code_dictation listen_spelling sentence_dictation
listening_comprehension listen_choice listen_number listen_time
""".split())


def normalize_reference(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())
STEP_REFS = {
    "exercise": "exercise_id", "example_card": "example_id", "vocabulary_card": "vocabulary_id",
    "reading_card": "reading_id", "dialogue_card": "dialogue_id", "explanation": "text_th",
}


class Source(BaseModel):
    model_config = ConfigDict(extra="allow", strict=True)


class Identified(Source):
    id: str = Field(min_length=1, max_length=100)


class Letter(Identified):
    upper: str
    lower: str
    name_ipa_uk: str
    name_ipa_us: str
    name_th_approx: str
    vowel_letter: bool
    letter_position: str
    example_word_id: str
    audio_id: str


class Translation(Source):
    en: str
    th: str


class PronunciationCandidate(Source):
    token: str
    variants_arpabet: list[list[str]]


class Vocabulary(Identified, Translation):
    pos: str
    ipa_us: str | None
    example_en: str
    example_th: str
    audio_id: str
    example_audio_id: str
    spelling_audio_id: str | None
    pronunciation_status: str | None = None
    pronunciation_candidates: list[PronunciationCandidate] | None = None


class Example(Identified, Translation):
    audio_id: str
    vocabulary_id: str | None = None


class Turn(Translation):
    speaker: str
    audio_id: str


class Dialogue(Identified):
    title_th: str
    turns: list[Turn]


class ReadingQuestion(Source):
    en: str
    answer: str


class Reading(Identified, Translation):
    title_th: str | None = None
    audio_id: str
    questions: list[ReadingQuestion]


class Exercise(Identified):
    lesson_id: str
    type: str
    prompt: str = Field(min_length=1)
    answer: str = Field(min_length=1)
    explanation_th: str
    audio_id: str | None
    availability: Literal["ready", "requires_approved_audio"]
    grading: Literal["exact_choice", "exact_case_sensitive", "reference_match_else_review", "self_review"]
    options: list[str] | None = None
    resource_id: str | None = None
    accepted_answers: list[str] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def check_rules(self):
        if self.grading == "exact_choice" and (
            not self.options or len(set(self.options)) != len(self.options) or self.answer not in self.options
        ):
            raise ValueError("Choice items require unique options containing the reference answer")
        if self.availability == "requires_approved_audio" and not self.audio_id:
            raise ValueError("Audio-dependent items require an audio reference")
        if self.accepted_answers:
            answers = [normalize_reference(answer) for answer in [self.answer, *self.accepted_answers]]
            if (self.grading != "reference_match_else_review" or not all(answers)
                    or len(set(answers)) != len(answers)):
                raise ValueError("Alternative answers require unique, non-empty reference-matched responses")
        return self


class Media(Identified):
    text_en: str
    mode: str
    speaker_slot: str | None
    status: Literal["pending_generation", "unavailable", "ready", "failed"]
    uri: str | None
    context: str | None = None
    locale: str | None = None
    voice: str | None = None
    generation_version: str | None = None
    storage_key: str | None = None

    @model_validator(mode="after")
    def check_uri(self):
        if self.status == "ready" and not self.uri:
            raise ValueError("Ready media requires a URI")
        return self


class Step(Source):
    type: str
    text_th: str | None = None
    vocabulary_id: str | None = None
    example_id: str | None = None
    exercise_id: str | None = None
    reading_id: str | None = None
    dialogue_id: str | None = None

    @model_validator(mode="after")
    def check_target(self):
        expected = STEP_REFS.get(self.type)
        if expected and not getattr(self, expected):
            raise ValueError(f"Step {self.type} requires {expected}")
        return self


class CompactLesson(Identified):
    sequence: PositiveInt
    title_th: str
    explanation_th: str
    objective_th: str
    estimated_minutes: PositiveInt
    exercise_ids: list[str]


class StructuredLesson(CompactLesson):
    example_ids: list[str]
    vocabulary_ids: list[str]
    steps: list[Step]


class AggregateCheckpoint(Source):
    exercise_ids: list[str]
    suggested_text_accuracy: float = Field(ge=0, le=1)
    audio_scoring: str
    certification: bool


class FormativeCheckpoint(Identified):
    title_th: str
    exercise_ids: list[str]
    formative_only: bool


class ReviewSet(Source):
    day: PositiveInt
    exercise_ids: list[str]
    note_th: str


class Counts(Source):
    letters: int
    vocabulary: int
    lessons: int
    exercises: int
    dialogues: int
    audio_requests: int
    audio_ready: int
    examples: int
    readings: int
    checkpoints: int
    review_sets: int
    exercises_without_audio: int
    exercises_requiring_audio: int


class EditorialQA(Source):
    status: str
    language_review: str
    audio_review: str
    website_integration: str


class Chapter(Identified):
    schema_version: Literal["2.1.0-chapter"]
    sequence: PositiveInt
    level_target: str
    title_en: str
    title_th: str
    status: str
    prerequisites: list[str]
    objectives_th: list[str]
    letters: list[Letter]
    vocabulary: list[Vocabulary]
    lessons: list[StructuredLesson | CompactLesson]
    dialogues: list[Dialogue]
    reading: Reading
    exercises: list[Exercise]
    audio_requests: list[Media]
    checkpoint: AggregateCheckpoint
    review_plan_days: list[PositiveInt]
    notes_th: list[str]
    counts: Counts
    examples: list[Example]
    readings: list[Reading]
    checkpoints: list[FormativeCheckpoint]
    review_sets: list[ReviewSet]
    qa: EditorialQA

    @model_validator(mode="before")
    @classmethod
    def adapt_lesson_shapes(cls, value):
        if isinstance(value, dict) and isinstance(value.get("lessons"), list):
            return {
                **value,
                "lessons": [
                    (StructuredLesson if isinstance(row, dict) and
                     {"steps", "example_ids", "vocabulary_ids"} & row.keys()
                     else CompactLesson).model_validate(row)
                    for row in value["lessons"]
                ],
            }
        return value


def lesson_steps(lesson):
    if isinstance(lesson, StructuredLesson):
        return [step.model_dump(exclude_unset=True) for step in lesson.steps]
    return [
        {"type": "explanation", "text_th": lesson.explanation_th},
        *({"type": "exercise", "exercise_id": item} for item in lesson.exercise_ids),
    ]


def extras(model, path=""):
    """Return unknown field paths from validated records while raw data stays private."""
    if isinstance(model, Source):
        for name in model.model_extra:
            yield f"{path}/{name}"
        for name in type(model).model_fields:
            yield from extras(getattr(model, name), f"{path}/{name}")
    elif isinstance(model, list):
        for index, value in enumerate(model):
            yield from extras(value, f"{path}/{index}")
