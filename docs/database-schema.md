# Database schema

The application owns a private schema named `english_connection`. The Supabase catalog verifies **15 tables**, including the Alembic version marker, and **48 validated constraints** (15 primary keys, 18 foreign keys, 13 unique constraints, and 2 checks). The 132-chapter source uses the same chapter, exercise and step contracts as the earlier 101-chapter snapshot. Revision `0002_private_acl` changes privileges. It adds no content tables or columns.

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

Chapter-scoped record tables use a composite primary key of chapter, revision and source ID and a unique position within that revision. The importer checks the nested JSON references and prerequisite graph. The database enforces the declared relational foreign keys independently. The read-only verification tool compares each published row and archive against the validated source and reports the catalog constraints.

## Roles and transport

- The migration role owns the schema. The import role can insert the content records, read the source revision data needed for version checks, and update the publication pointer. The runtime role can read the API projections and grading data. It cannot read the raw source archive or write content.
- The private schema grants no usage to `PUBLIC`, `anon`, `authenticated`, `authenticator`, or `service_role`. The Supabase Auth schema remains managed by Supabase. Account-owned tables and RLS policies belong to the later authenticated-learning implementation.
- The local Supabase configuration uses the shared session pooler. Vercel uses the shared transaction pooler with the same restricted runtime role, `sslmode=verify-full`, and the bundled public Supabase CA. Client TLS and database-session TLS describe different segments of the connection. See [Supabase PostgreSQL connection documentation](https://supabase.com/docs/guides/database/connecting-to-postgres).

Run `python -m scripts.verify_content --report local/content-verification.json` with the server-only migration URL to compare the database to the source without changing either.
