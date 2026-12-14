# English Connection redesign

## Baseline

Baseline browser captures are under `local/ui-redesign/before/`. The running app exposed two sidebar destinations. The overview separated the course link from resume and used a large static banner. Curriculum paged through all chapters without level or topic search. Chapter detail linked ordered lessons and checkpoints. The player preserved exact-step resume and server grading, but used a global translation checkbox, native section selector, and generic answer inputs. Reading and dialogue were reachable only through known lesson steps. Mobile navigation opened inside the shell.

| Baseline surface | Capture | Redesign scope |
| --- | --- | --- |
| Overview and navigation | overview, mobile-menu | Resume, study suggestions, collapsible rail and modal drawer |
| Curriculum and chapter | curriculum, chapter | Six volume filters, search, lesson counts, objectives and prerequisites |
| Lesson and translation | lesson, vocabulary | Focused player, outline, progress, local reveals and persistent display mode |
| Reading and dialogue | reading, dialogue | Libraries, glossary, role practice and lesson integration |
| Feedback and assessment | feedback, assessment | Interaction families, server grading, local results |
| Media | media | Accurate readiness and local speaking alternatives |
| Vocabulary, grammar, writing, review, saved items, progress and settings | No dedicated baseline routes | Dedicated destinations backed by source or device-local records |

Read-only verification matched all 132 published revisions and their source bytes and records. The six volumes each contain 22 chapters. The corpus has 1,587 lessons (1,574 structured and 13 compact), 4,470 vocabulary senses across 2,505 distinct spelling/POS forms, 6,172 examples, 663 dialogues, 397 readings, 27,528 exercises, 396 formative checkpoints plus 132 aggregate checkpoints, 528 review sets, 131 prerequisite edges, and 15,270 pending audio requests. The private schema is at `0002_private_acl` with 15 tables and 48 validated constraints. The runtime role can read media state but lacks review-set and media-payload SELECT.

## References

- [Busuu English course](https://www.busuu.com/en/course/learn-english-online), Complete English and tailored courses. Group curriculum by level and keep the next course action prominent.
- [The Babbel Method](https://www.babbel.com/the-babbel-method), situational dialogue and contextual rule explanations. Keep explanation, examples and practice connected.
- [Memrise homepage](https://www.memrise.com/), “Hear it. Learn it. Copy it.” Keep vocabulary in context and offer focused recall.
- [LingQ English homepage](https://www.lingq.com/en/), reader screenshot with selected word and meaning popover. Keep glossary inspection within the passage.
- [Anki homepage](https://apps.ankiweb.net/), flashcard workflow and challenging material. Separate reveal, retrieval and review.
- [Linear design refresh](https://linear.app/now/behind-the-latest-design-refresh), location/view header blueprint. Separate navigation, current location and local filters.
- [Duolingo Practice tab](https://blog.duolingo.com/guide-to-duolingo-practice-hub/), official skill navigation, mistake review, vocabulary match and listening screens. Keep feedback, repeat practice and media-dependent actions distinct. The marketing homepage returned an iframe.
- [British Council LearnEnglish Present simple](https://learnenglish.britishcouncil.org/free-resources/grammar/a1-a2/present-simple), examples, explanation, irregular forms and practice. Keep the explanation, examples and source exercise together. The generic homepage was inaccessible through the browsing tool.

## Exercise coverage

Counts and rule variants were derived from every recursively discovered JSON file. The browser exercise suite selects the first stable source instance of each type, confirms that unanswered payloads withhold answers and explanations, then checks the interaction and server result or the explicit unavailable state.

| Source type | Count | Required prompt or payload and interaction | Source grading and post-submit feedback | Current media | Browser coverage |
| --- | ---: | --- | --- | --- | --- |
| `choice` | 1,223 | Source option order, answer cards | Exact choice, source reference and explanation | Text | Real submission |
| `code_dictation` | 6 | Audio and case-sensitive code field | Case-sensitive exact, grading withheld | Pending approved audio | Real unavailable state |
| `dialogue_response` | 655 | Scripted speaker prompt and multiline response | Self-review, source reference and explanation | Text | Real submission |
| `email_transcription` | 3 | Spoken-style source text and address field | Case-sensitive exact, source reference and explanation | Text | Real submission |
| `error_correction` | 6 | Source error context and editing field | Case-sensitive exact, source reference and explanation | Text | Real submission |
| `fill_blank` | 5 | Source blank and inline field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `letter_case` | 26 | Letter prompt and case-sensitive field | Case-sensitive exact, source reference and explanation | Text | Real submission |
| `listen_choice` | 34 | Audio and source-order answer cards | Exact choice, grading withheld | Pending approved audio | Real unavailable state |
| `listen_number` | 32 | Audio and numeral field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `listen_spelling` | 4,392 | Audio and spelling field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `listen_time` | 48 | Audio and time field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `listening_comprehension` | 786 | Audio and short comprehension field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `listening_letter` | 48 | Audio and source choice cards or short field | Normalized reference match or self-review (32) / Exact choice (16), grading withheld | Pending approved audio | Real unavailable state |
| `number_to_words` | 32 | Source numeral and short field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `open_response` | 3 | Open prompt and multiline editor | Self-review, source reference and explanation | Text | Real submission |
| `plural_form` | 37 | Source singular and short field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `proofreading` | 55 | Source text and prefilled editing field where delimited | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `reading` | 13 | Short response and linked passage where supplied | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `reading_comprehension` | 786 | Short response and matching published passage | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `recall_meaning` | 4,392 | English cue and meaning field | Self-review, source reference and explanation | Text | Real submission |
| `recall_word` | 4,361 | Thai cue and recall field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `self_explanation` | 605 | Source concept and multiline response | Self-review, source reference and explanation | Text | Real submission |
| `sentence_dictation` | 60 | Audio and transcription field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `situation_response` | 6 | Situational prompt and multiline response | Self-review, source reference and explanation | Text | Real submission |
| `speaking` | 2 | Source prompt and voluntary local recording | Self-review, grading withheld | Local playback, scoring unavailable | Real prompt and recording fixture |
| `spelling_dictation` | 26 | Audio and spelling field | Normalized reference match or self-review, grading withheld | Pending approved audio | Real unavailable state |
| `time_to_words` | 48 | Source time and short field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `translate_dialogue` | 1,638 | Source dialogue line and multiline response | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `translate_th_en` | 4,399 | Source Thai cue and multiline response | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `translation` | 5 | Source Thai sentence and multiline response | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `verb_inflection` | 39 | Source person and tense cue with short field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `vocab_recall` | 51 | Source lexical cue and short field | Normalized reference match or self-review, source reference and explanation | Text | Real submission |
| `word_order` | 3,706 | Source-order tiles with punctuation and editable text | Normalized reference match or self-review, source reference and explanation | Text | Real submission |

All 786 numbered comprehension prompts matched both their passage position and question text. Three thousand four hundred ninety-one word-order prompts can reconstruct the reference from the source tokens alone under case folding. The other 215 require punctuation adjustment, which the tile controls and text editor support. The supplied types have no matching exercise contract. Matching in the vocabulary library is an optional contextual flashcard mode using published word senses.

## Route and component coverage

Baseline image names are under [before](../local/ui-redesign/before/). Routes with no prior standalone screen are marked “shared step” or “new.” The desktop filenames below have the prefix `1440x900-light-` and are under [after](../local/ui-redesign/after/). Dark counterparts and responsive variants use the viewport and theme in the filename.

| Route or state | Baseline | Redesigned capture and behavior |
| --- | --- | --- |
| Overview `#/` | overview | overview, version-aware resume, real progress, source-based shortcuts |
| Navigation | overview, mobile-menu | overview, collapsed, and viewport-matched drawer |
| Curriculum `#/curriculum` | curriculum | curriculum, curriculum-selector, no-results, volume/level/search filters and final B2 deep link |
| Chapter `#/curriculum/<chapter>` | chapter | chapter, prerequisites, objectives, study and checkpoint actions |
| Lesson `#/curriculum/<chapter>/lesson/<id>/<step>` | lesson, vocabulary, feedback, media | teaching, translation, feedback, media-pending, ordered steps and exact resume |
| Translation | vocabulary checkbox | translation-revealed, translation-bilingual, translation-english |
| Vocabulary `#/vocabulary` | shared step | vocabulary, chapter-search, flashcard, POS filtering, local recall and contextual matching |
| Grammar `#/grammar` | shared explanation | grammar, published lesson explanations, bilingual examples and source exercise links |
| Reading `#/reading` | reading | reading, glossary with focus return, grounded comprehension context |
| Dialogues `#/dialogues` | dialogue | dialogue, differentiated speakers, turn order, scripted role rehearsal |
| Listening `#/listening` | media | listening, media-pending and approved-audio-fixture, chapter and type filter |
| Speaking `#/speaking` | new | speaking, local recorder with browser permission, playback and deletion |
| Writing `#/writing` and skill sessions `#/practice/…` | shared exercise | writing, source interaction types and bounded practice sets |
| Review `#/review` | new | review, 528 supplied sets and retry from device-local mistakes |
| Assessments `#/assessments` and checkpoint player | assessment | assessments, assessment-player, per-definition readiness, deferred on-screen feedback and recap |
| Progress `#/progress` | new | progress, progress-with-attempt, date filters and curriculum denominator |
| Saved items `#/saved` | new | saved-empty, saved-populated, deep links and removal |
| Settings `#/settings` | sidebar and header | settings, theme, translation, session size and audio speed |
| Request states | generic text | loading, error with retry, no-results and pending media |

## Data and implementation decisions

- The frontend uses React, self-hosted Inter and Noto Sans Thai, Lucide, shared CSS tokens, and Radix Select and Dialog where they match the interaction. The searchable chapter picker uses a modal with grouped options and arrow-key navigation. At desktop widths the lesson outline is visible by default. It collapses by default at narrower widths and remembers explicit changes.
- Existing chapter, lesson, checkpoint, answer endpoints, hash links and resume storage remain compatible. New read projections support the published catalog, skill libraries, assessment readiness and media status. Direct skill activity submissions use the same version-checked grading function and no-store response. Reading questions expose prompts only. Source translations and the glossary are withheld in exercise context. Checkpoint explanations for submissions in the current player session become visible in its recap.
- The published database and private schema use the existing accounts and duties. The review index is an ignored, version-matched sidecar generated from source review definitions, containing notes and activity IDs only. Runtime grading and reading remain database-backed. Schema migrations, grants, published records and source files needed no changes.
- Browser-local progress counts a lesson after all steps are opened and its recap is reached. The number of submitted answers is tracked separately, with up to 3,000 recent attempts retained. A pending audio exercise can be visited or skipped without adding an attempt. Open responses that differ from the reference still receive source-defined self-review. Flashcard recall is session-local and self-assessed or compared against the displayed sense.
- Grammar uses the lesson text and examples as supplied. The source has no separate rule and exception fields. Dialogue role rehearsal is scripted. Speech recording is local and temporary. No CEFR certificate, cross-device progress, full spaced scheduling, course-audio generation, external speech scorer or language-model calls are present.

## Local execution

Using the root configuration already set up for Supabase, generate the index and start these services in separate terminals.

```powershell
.venv/Scripts/python -m scripts.review_index
.venv/Scripts/python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000
npm.cmd --prefix frontend run dev
```

Open http://127.0.0.1:5173. The approved-audio branch expects a reviewed file using the version-and-ID path described in the README. Production currently reports all 15,270 requests pending. The available-media capture uses a browser fixture. The backend playback and grading tests use a synthetic file and an isolated local PostgreSQL database.

## Verification results

- Backend lint passed. Pytest passed 15 tests with the isolated local PostgreSQL database and its runtime role, including the read-only projection, publication, server grading and approved audio fixture tests. The installed Starlette test client emitted one httpx deprecation warning.
- TypeScript, ESLint, Vite production build and both route unit tests passed. Chrome passed 47 browser tests, including every one of the 33 source types, both listening-letter payload forms, linked and unlinked reading, the final B2 chapter, real lesson completion and revisit, review continuation, incorrect answer history, exact-step reload, keyboard navigation, translation preferences, assessment feedback, and media fixtures.
- Compared captures in both themes at 1440×900, 1280×800, 768×1024, 390×844 and 360×800. The 720×450 CSS-viewport sample exercised the layout width corresponding to 200% reflow from 1440×900. The [viewport log](../local/ui-redesign/after/verification.json) records 96 route/theme/viewport checks with zero page errors or horizontal overflow. The [axe-core report](../local/ui-redesign/after/accessibility.json) found zero automated WCAG-tagged violations across 32 route/theme samples. The accessibility review also included keyboard focus and overlay interaction.
- The [desktop light contact sheet](../local/ui-redesign/contact-desktop-light.png), [desktop dark contact sheet](../local/ui-redesign/contact-desktop-dark.png), [mobile contact sheet](../local/ui-redesign/contact-mobile-dark.png) and [tablet contact sheet](../local/ui-redesign/contact-tablet.png) include route and state captures. The final visual pass tightened the mobile reader filters, constrained dialogue line length, and batched grammar examples to remove the example-loading cascade.
- Before/after read-only Supabase reports matched on every field. Verification checked active source hashes and records, 132 chapters, 1,587 lessons, 4,470 vocabulary senses, 2,505 lexical forms, 6,172 examples, 663 dialogues, 397 readings, 27,528 exercises, 528 assessment definitions, 528 review sets, 15,270 pending media records, 131 prerequisites, revision `0002_private_acl`, 15 tables, 48 validated constraints, and the existing role separation.
