# Database schema

The application owns a private schema named `english_connection`. The Supabase catalog verifies **16 tables** and **51 validated constraints** after revision `0003_learning_events`. The learner migration adds an event table and an index. The 132 published chapters and their content table definitions did not change.

| Table | Purpose and relationships |
| --- | --- |
| `alembic_version` | Tracks the applied schema revision. The revision identifier is the primary key. |
| `chapter` | Holds stable chapter IDs and curriculum order. The positive sequence is unique. Its nullable publication pointer references a revision of the same chapter. |
| `chapter_version` | Owns immutable chapter revisions and stores provenance, the original SHA-256, adapter version, private source payload and public metadata. Its chapter and revision form the primary key. Source hash and adapter version are unique within a chapter. |
| `prerequisite` | Stores recommended chapter edges. Chapter, revision and target form the primary key. The source revision has a foreign key. The target is validated across the local corpus and may remain unresolved during a partial import. |
| `lesson` | Stores objectives, explanation and ordered study steps. Steps refer to vocabulary, examples, activities, dialogues and readings through validated source IDs. |
| `lexeme` | Groups exact spellings by part of speech. Spelling and part of speech are jointly unique. |
| `lexical_sense` | Stores contextual meanings, usage examples and pronunciation metadata per source vocabulary ID. Each sense references one lexical form. |
| `example` | Stores standalone bilingual examples. An optional foreign key points to a vocabulary sense in the same chapter revision. |
| `letter` | Preserves alphabet forms, source pronunciation and example-word links. The importer validates the vocabulary and media references. |
| `dialogue` | Stores the supplied turn order, speakers, bilingual text and media references. Turns are nested JSON records. |
| `reading` | Stores bilingual readings, source questions and reference answers. The API projects reading questions without their answers. |
| `activity` | Stores prompts, answer rules, choices and explanations. Foreign keys bind it to its lesson and optional reading and audio in the same revision. An index covers chapter, revision and lesson. |
| `assessment` | Holds the aggregate chapter checkpoint and formative assessments, including their ordered activity references. |
| `review_set` | Preserves scheduled review-day definitions and their ordered activity references. |
| `media` | Holds media requests, state and text hash, plus optional locale, voice, generation version and storage key. A check constraint restricts the state. |
| `learning_event` | Stores an account's typed study, bookmark, attempt, resume and review-rating events. The primary key is the Auth user ID and client-generated event UUID. A per-user cursor index supports incremental sync. The foreign key to `auth.users` deletes the events when the Auth user is deleted. |

Chapter-scoped record tables use a composite primary key of chapter, revision and source ID and a unique position within that revision. The importer checks the nested JSON references and prerequisite graph. The database enforces the declared relational foreign keys independently. The read-only verification tool compares each published row and archive against the validated source and reports the catalog constraints.

## Roles and transport

- The migration role owns the schema. The import role can insert the content records, read the source revision data needed for version checks, and update the publication pointer. The runtime role can read the API projections and grading data. It cannot read the raw source archive or write content.
- The private schema grants no usage to `PUBLIC`, `anon`, `authenticated`, `authenticator`, or `service_role`. The runtime role additionally has SELECT and INSERT on `learning_event` and usage of its identity sequence. The import role has no access to learner data.
- FastAPI verifies the bearer token and confirmed email with Supabase Auth, then sets the verified UUID in the current database transaction. The API filters by that UUID and forced row-level security checks it independently for reads and writes. Transactions without a learner UUID see zero rows. The runtime role has no learner UPDATE or DELETE grant.
- The local Supabase configuration uses the shared session pooler. Vercel uses the shared transaction pooler with the same restricted runtime role, `sslmode=verify-full`, and the bundled public Supabase CA. Client TLS and database-session TLS describe different segments of the connection. See [Supabase PostgreSQL connection documentation](https://supabase.com/docs/guides/database/connecting-to-postgres).

Run `python -m scripts.verify_content --report local/content-verification.json` with the server-only migration URL to compare the database to the source without changing either.
