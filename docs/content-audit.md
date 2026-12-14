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
| Media | 15,270 requests, 15,270 pending generation, 0 URIs, 0 marked ready |

All 101 previously imported files match their earlier SHA-256 hashes. The 31 additions introduce no new schema version, exercise type, lesson-step type, or required relationship. The complete import validated with zero errors and 132 notices about distinct aggregate and formative checkpoint definitions. No unknown fields were found.

All chapter IDs and sequences are unique. The 131 prerequisite references form the preceding-chapter chain. The validator found no missing or invalid prerequisites, broken record references, duplicate IDs within a collection, or contradictory exercise ownership. The import snapshot ends at sequence 132 (`ec-v06-u22`, B2).

The first chapter uses the compact lesson shape with 13 lessons, explanation paragraphs, and explicit exercise lists. The other 1,574 lessons use ordered steps for explanation, vocabulary, examples, dialogue, readings, and exercises. Shape variants include optional exercise choices or reading links, pronunciation candidates and nullable IPA, optional standalone example vocabulary links, optional audio context and nullable speaker slots, and optional reading titles. All 132 legacy reading objects duplicate the first plural reading. The aggregate checkpoint and first formative set use different item selections across the inventory. The importer preserves both definitions. Review sets use chapter-scoped day keys. Dialogue turns and reading questions have positional identities.

Curated IPA is null for 4,392 vocabulary records. Those records supply pronunciation candidates. Spelling audio is null for 458 vocabulary records. All chapters mark language as awaiting independent review. The importer preserves these source states and the interface displays pending audio without a playable control.

| Rendering policy | Source types |
| --- | --- |
| Text choices | `choice` |
| Case-sensitive text | `letter_case`, `error_correction`, `email_transcription` |
| Reference comparison or self-review | `vocab_recall`, `open_response`, `reading`, `fill_blank`, `translation`, `recall_meaning`, `recall_word`, `translate_th_en`, `dialogue_response`, `reading_comprehension`, `translate_dialogue`, `self_explanation`, `situation_response`, `word_order`, `plural_form`, `number_to_words`, `verb_inflection`, `time_to_words`, `proofreading` |
| Audio unavailable | `listening_letter`, `spelling_dictation`, `code_dictation`, `listen_spelling`, `sentence_dictation`, `listening_comprehension`, `listen_choice`, `listen_number`, `listen_time` |
| Speaking unavailable | `speaking` |

Word ordering uses source-backed typing. Matching has no source records. Reference comparison uses Unicode normalization, case folding, and whitespace normalization. A different response is offered for self-review, since the sources have one reference string and do not enumerate all valid alternatives. Reading question answers remain private to the importer and database in this slice.

The first vertical slice starts at chapter 2 because its source explicitly links vocabulary, examples, dialogue, readings, practice and checkpoints. Chapter 1 is available through the compact adapter and has its original explanation, activities and checkpoints.
