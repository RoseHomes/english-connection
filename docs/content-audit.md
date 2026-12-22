# Content audit

Run `python -m scripts.inventory --output local/inventory.json` from the project root. It discovers JSON recursively, rejects duplicate JSON keys, hashes original bytes, aggregates structural shapes, and checks IDs and references. The importer adds field-level validation and emits a private local report.

| Scope | Verified inventory |
| --- | --- |
| Files and version | 132 readable files, all `2.1.0-chapter`, all `editorial_draft` |
| Volume 01, A1 | `ec-v01-u01`–`ec-v01-u22`, sequence 1–22 |
| Volume 02, A1–A2 | `ec-v02-u01`–`ec-v02-u22`, sequence 23–44 |
| Volume 03, A2 | `ec-v03-u01`–`ec-v03-u22`, sequence 45–66 |
| Volume 04, B1 | `ec-v04-u01`–`ec-v04-u22`, sequence 67–88 |
| Volume 05, B1–B2 | `ec-v05-u01`–`ec-v05-u22`, sequence 89–110 |
| Volume 06, B2 | `ec-v06-u01`–`ec-v06-u22`, sequence 111–132 |
| Study records | 1,587 lessons, 4,470 contextual vocabulary senses, 6,172 standalone examples, 26 letters |
| Context | 663 dialogues and 1,672 turns, 397 readings and 799 reading questions |
| Assessment and review | 132 aggregate checkpoints, 396 formative checkpoints, 528 review sets |
| Exercises | 27,528 across 33 types. 22,096 source-ready, including 2 speaking. 5,432 require approved audio |
| Media source and publication | 15,270 source requests. All 15,270 have ready media references in production. |

All 101 previously imported files match their earlier SHA-256 hashes. The 31 additions introduce no new schema version, exercise type, lesson-step type, or required relationship. The complete import validated with zero errors and 132 notices about distinct aggregate and formative checkpoint definitions. No unknown fields were found.

All chapter IDs and sequences are unique. The 131 prerequisite references form the preceding-chapter chain. The validator found no missing or invalid prerequisites, broken record references, duplicate IDs within a collection, or contradictory exercise ownership. The import snapshot ends at sequence 132 (`ec-v06-u22`, B2).

The first chapter uses the compact lesson shape with 13 lessons, explanation paragraphs, and explicit exercise lists. The other 1,574 lessons use ordered steps for explanation, vocabulary, examples, dialogue, readings, and exercises. Shape variants include optional exercise choices or reading links, pronunciation candidates and nullable IPA, optional standalone example vocabulary links, optional audio context and nullable speaker slots, and optional reading titles. All 132 legacy reading objects duplicate the first plural reading. The aggregate checkpoint and first formative set use different item selections across the inventory. The importer preserves both definitions. Review sets use chapter-scoped day keys. Dialogue turns and reading questions have positional identities.

Curated IPA is null for 4,392 vocabulary records, which supply pronunciation candidates. Spelling audio is null for 458 vocabulary records. Editorial status remains recorded in the source. Published playback uses the ready database media references.

| Rendering policy | Source types |
| --- | --- |
| Text choices | `choice` |
| Case-sensitive text | `letter_case`, `error_correction`, `email_transcription` |
| Reference comparison or self-review | `vocab_recall`, `open_response`, `reading`, `fill_blank`, `translation`, `recall_meaning`, `recall_word`, `translate_th_en`, `dialogue_response`, `reading_comprehension`, `translate_dialogue`, `self_explanation`, `situation_response`, `word_order`, `plural_form`, `number_to_words`, `verb_inflection`, `time_to_words`, `proofreading` |
| Audio-dependent exercises | `listening_letter`, `spelling_dictation`, `code_dictation`, `listen_spelling`, `sentence_dictation`, `listening_comprehension`, `listen_choice`, `listen_number`, `listen_time` |
| Browser recording and reference comparison | `speaking` |

Word ordering offers rearrangeable tiles and typed entry. Reference comparison uses Unicode normalization, case folding, and whitespace normalization for the primary reference and any declared alternatives. Other responses are offered for self-review. Reading keys stay private until the exercise has been graded.

The compact adapter serves chapter 1 with its explanations, activities and checkpoints. The corrected reading activities link directly to their passages. Subsequent chapters use ordered study steps.

The final audit generated per-volume screening ledgers with hashes for every source chapter and tracked record. Three canonical revisions added 188 acceptable answer variants across 116 exercises, linked four reading exercises to passages and clarified two explanation records. These revisions are active in production, with previous revisions and all existing media preserved. Contextual English and Thai review continues during use. [Final audit and release state](final-audit.md)
