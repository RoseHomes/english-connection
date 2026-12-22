# Architecture and migration plan

## Content boundary

The source directory is private input to the local inventory and import tools. The React bundle and FastAPI runtime have no source-file lookup. FastAPI reads the active version of each chapter from PostgreSQL. Activity answers, grading metadata, feedback, raw source payloads, and reading answer keys are outside the unanswered response projections.

Import uses a strict Pydantic adapter for the observed `2.1.0-chapter` edition. Compact lessons become an explanation followed by their existing exercise references. Structured lessons keep their supplied step sequence. Source identity, provenance, all source fields, and both checkpoint representations survive import. Unknown fields are reported and retained in the private payload. Unsupported activity or step types are reported and shown as unavailable when reached. A distinct schema version requires an explicit adapter.

The database keeps chapter identity separate from immutable revisions. A revision ID combines the source SHA-256 with the adapter version. Lesson, vocabulary sense, example, reading, dialogue, activity, assessment, media, and review records are keyed by chapter, version, and source ID. Lexemes group exact written forms by part of speech while contextual senses keep their own source IDs and translations. Ordered dialogue turns and reading questions remain nested in their parent payloads. Foreign keys enforce revision ownership, activity-to-lesson, activity-to-reading, activity-to-audio, and example-to-sense links. The validator checks the complete in-file reference graph across the supplied inventory. The only cross-chapter references in this edition are prerequisites. Prerequisite target IDs may remain unresolved when the curriculum is incomplete. An unresolved chapter-shaped prerequisite is a warning and invalid or forward prerequisite references are errors.

The importer uses one transaction and a transaction-scoped advisory lock per batch. Blank imports, validation errors, and database errors leave published pointers unchanged. Reimporting an identical source hash is idempotent. Everything omitted from a subsequent import stays in the database. Changes to IDs, activity grading or ownership, lesson path structure, and checkpoint definitions require review before publishing via `--allow-revision`. A change to chapter sequence requires a separate migration. Historical versions are retained, and learner attempts and resume positions retain the revision in which they were recorded.

## Database and Supabase plan

The first Alembic revision creates the private `english_connection` schema and its own version marker. Run `scripts.inspect_database` against each locally configured target, compare the host and database in the local connection settings with the intended project, and review the reported database name, Supabase Auth schema indicator, TLS state, and existing application tables. A matching database name alone does not uniquely identify a Supabase project. Save the offline Alembic SQL locally and inspect it before opening a migration connection. Set `EC_CONFIRMED_DATABASE` only after target verification. A pre-existing application schema without an Alembic marker is blocked. The initial downgrade requires a separately reviewed restoration plan.

Revision `0002_private_acl` explicitly revokes any private schema and table grants to Supabase API roles. The final table list and constraints are documented in the [database schema](database-schema.md).

Use the server-side `postgresql+psycopg` driver and TLS. Supabase credentials, DNS endpoints, and network access belong in local configuration. The API role has read access only to the runtime tables and columns it needs. The system never grants the private schema to `PUBLIC`, Supabase `anon`, or `authenticated`. Keep the schema outside PostgREST's exposed schemas. `scripts/grant_runtime.sql` assumes an administrator has created the restricted `ec_runtime` role. Keep Alembic ownership and content import privileges separate from FastAPI runtime privileges. An importer needs schema usage, read access to historical versions, INSERT on the versioned content tables, and permission to update the chapter publication pointer. The importer grants are defined in `scripts/grant_import.sql`. The import role needs no rights to Supabase Auth or project settings.

Revision `0003_learning_events` adds a learner event log to the private schema. FastAPI calls Supabase Auth's user endpoint to verify the bearer token and requires a confirmed email. Each transaction sets the verified subject locally for RLS. Per-user transaction locks serialize cursor assignment, while client-generated IDs make retries idempotent. The browser replays events from IndexedDB and sends its pending events when connectivity returns. Study visits merge by union, completion is retained, and resume and bookmark changes use event time with a deterministic tie-breaker. The browser clock also drives review due times. Keep device time set automatically for consistent offline ordering.

Revision `0004_placement_attempt` stores placement attempts independently of the learning-event stream. Verified accounts use the same Auth identity. The server matches a guest cookie digest until the learner imports a guest attempt into an account. PostgreSQL serializes starts and answer submissions. Only the current question and the completed aggregate result are sent to the browser. See [placement scoring](placement.md) and [schema verification](database-schema.md).

The corrected editions of `ec-v01-u01`, `ec-v01-u11` and `ec-v01-u17` are active on Supabase. Activation carried the unchanged, approved media bindings into the new versions in the same transaction as the publication-pointer update. The previous versions remain available for rollback. For a rollback, pair the restored publication pointers with the corresponding review index. The private activation record contains both sets of version IDs.

## Runtime and media

REST v1 uses cursor pagination for curriculum, bounded chapter resources, and one step per request. The API permits same-version study of a published chapter and returns HTTP 409 when a client requests a stale revision. Choice and case-sensitive checking are explicit source rules. A reference match is reported separately from self-review. Other plausible responses can be compared with the reference without receiving a wrong mark. A missing audio item has a visible unavailable state and its answer endpoint refuses grading.

Reference-matched exercises may declare `accepted_answers` in their private source. The server normalizes these forms using the same rule as the primary reference and keeps the list out of unanswered responses. The browser presents an accepted response with the original reference for comparison. An editorial change to an accepted answer is treated as a grading revision by the importer.

Media metadata stays separate from binary objects. The offline renderer deduplicates reviewed recipes and caches encoded files. Publication validates the active revision and original text hash, then writes the existing operational media fields after verifying the stored object. Local playback supports byte ranges. Hosted playback uses version-checked redirects to Supabase Storage. Dictation and listening activities withhold the transcript and use the existing server grading rules. Speaking recordings stay in the browser. [Audio workflow](audio.md).

The skill libraries use allowlisted projections of published content. The curriculum listing aggregates real lesson counts. The grammar library includes up to three source-linked examples per lesson alongside the original explanation and practice route. A version-matched navigation index supplies review-set notes and exercise IDs. Questions and grades still come from PostgreSQL. The learner service stores personal results, with legacy results imported from the browser. These statistics are for the learner's own use.

The dialogue library exposes a response exercise ID when the published lesson contains the dialogue and a unique ready `dialogue_response` exercise for its opening and reply. FastAPI checks the authored prompt and reference within that lesson and returns only the matching ID. The interaction button opens that exercise with the existing grading and progress identifiers. When a dialogue has multiple speakers and no unique ready match, the button starts role practice on the same dialogue. The eight introductory dialogues in `ec-v01-u01` use role practice. Across the active curriculum, the remaining 655 dialogues each have a matching response exercise.

Guest history stays on the device until the learner selects the import action in the signed-in account panel. IndexedDB atomically moves the guest event IDs into that account's outbox. Repeated requests reuse the same IDs and account caches are scoped by Auth user. The previous browser keys seed the IndexedDB guest store once. Display preferences stay browser-local.

Saving a vocabulary sense enrolls it in spaced review. Removing it pauses scheduling and preserves rating history. Incorrect graded answers enroll the exercise revision in mistake review. Successful rechecks schedule future retrieval. Vocabulary ratings use intervals up to 365 days, with missed recall due again after ten minutes and mastery reached at an interval of at least 21 days. The daily view includes items already due, and counts today's reviews using the browser's local date. Curriculum review sets remain available by chapter. Bookmarks and resumes retain their recorded identities. If a new curriculum revision replaces a saved step, the app opens the updated chapter so the learner can choose where to continue.

## Local setup on Windows

Verified with Python 3.13.3, Node 22.15.0, npm 10.9.2, Docker Engine 29.7.2, PostgreSQL 17, and installed Chrome. Keep your private files under `docs/chapter/` and your connection values in a root `.env` or process environment. Use the [environment example](../.env.example) for Supabase connection variables.

1. Install the locked dependencies.

   ```powershell
   python -m venv .venv
   .venv/Scripts/python -m pip install -r requirements.lock
   npm.cmd --prefix frontend ci
   ```

2. Inventory and validate the supplied files. A dry run requires no database.

   ```powershell
   .venv/Scripts/python -m scripts.inventory --output local/inventory.json
   .venv/Scripts/python -m scripts.import_content --report local/dry-run.json
   ```

3. For an isolated local PostgreSQL instance, start a new container. This command binds the container to loopback and uses trust authentication for the disposable development instance. Pick an unused name and port if these are already taken.

   ```powershell
   docker run --name english-connection-local -e POSTGRES_DB=english_connection_local -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55439:5432 -d postgres:17
   $env:MIGRATION_DATABASE_URL = 'postgresql+psycopg://postgres@127.0.0.1:55439/english_connection_local'
   $env:IMPORT_DATABASE_URL = $env:MIGRATION_DATABASE_URL
   .venv/Scripts/python -m scripts.inspect_database
   .venv/Scripts/python -m alembic upgrade head --sql | Set-Content -Encoding utf8 local/migration.sql
   ```

4. Review the identity check and generated SQL. For this dedicated local database, set the confirmed target, migrate, and import the editorial drafts for development.

   ```powershell
   $env:EC_CONFIRMED_DATABASE = 'english_connection_local'
   .venv/Scripts/python -m alembic upgrade head
   .venv/Scripts/python -m scripts.import_content --report local/import.json --apply --publish --allow-drafts
   docker exec english-connection-local psql -U postgres -d english_connection_local -v ON_ERROR_STOP=1 -c "CREATE ROLE ec_runtime LOGIN"
   Get-Content scripts/grant_runtime.sql -Raw | docker exec -i english-connection-local psql -U postgres -d english_connection_local -v ON_ERROR_STOP=1
   ```

   If you already provisioned `ec_runtime` on this local instance, run just the grants command. The non-loopback connection path requires TLS. For a configured Supabase target, follow the inspection and migration review procedure in the [database and Supabase plan](#database-and-supabase-plan).

5. Run the backend and frontend in separate terminals. The default frontend proxy forwards same-origin `/api` requests to port 8000. `EC_API_ORIGIN` is a Vite development-server setting for a different local backend address. If using a different private source edition, run `.venv/Scripts/python -m scripts.review_index` after publishing it.

   ```powershell
   $env:DATABASE_URL = 'postgresql+psycopg://ec_runtime@127.0.0.1:55439/english_connection_local'
   .venv/Scripts/python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000
   ```

   ```powershell
   npm.cmd --prefix frontend run dev
   ```

   Open the [local website](http://127.0.0.1:5173). With Supabase configured in the root `.env`, start Uvicorn without the local Docker `DATABASE_URL` override above.

   The published catalog has 15,270 ready media references. Enable hosted playback locally by setting the public Supabase bucket URL in `EC_AUDIO_STORE`. For offline generation and storage setup, see [Audio, listening, and speaking](audio.md). Microphone clips are temporary and stay in the browser.

## Deploy on Vercel

Import the repository as one Vercel project using the following settings.

| Setting | Value |
| --- | --- |
| Root Directory | Repository root (leave blank or select `.`) |
| Framework Preset | FastAPI |
| Node.js Version | 22.x |
| Python | 3.13 from `.python-version` |
| Install Command | Default |
| Build Command | `npm --prefix frontend ci --include=dev && npm --prefix frontend run build` from `vercel.json` |
| Output Directory | Leave the override off. The FastAPI integration can promote the frontend assets to the CDN. |
| Functions | Region `bom1` (Mumbai), configured in `vercel.json` |

Add **`DATABASE_URL`** as a sensitive Production environment variable. In Supabase, open **Connect → Transaction pooler** and use that host, port `6543`, and database. Use the existing restricted username `ec_runtime.<project-ref>` and its URL-encoded password. Give Preview its own variable if preview builds should serve database-backed requests. Omit any developer-machine certificate path. The deployment entry point enforces `verify-full` TLS using the current pooler's public CA in `backend/data/supabase-ca.crt`, disables prepared statements and caps the client pool at one connection per function instance. Refresh the bundled certificate from Supabase's SSL configuration when the pooler CA changes. Keep `MIGRATION_DATABASE_URL` and `IMPORT_DATABASE_URL` in the private maintenance environment.

The validation connection used hostname-verified TLS to the pooler. PostgreSQL reported the pooler's database connection as unencrypted. The project owner can enable **Enforce SSL on incoming connections** in Supabase **Database → Settings → SSL Configuration** if encryption is required on both segments. Supabase restarts the database when applying this setting. [Supabase pooler TLS guidance](https://supabase.com/kb/troubleshooting/pg_stat_ssl-shows-ssl-false-when-connecting-via-the-connection-pooler-59edc3)

Set the Vercel build variable **`VERCEL_FASTAPI_STATIC_CDN`** to **`1`** in each deployed environment. This enables the Python builder's CDN promotion where supported. The deployment bundle includes the compiled React files so FastAPI can serve the HTML and assets from the same origin. The browser calls relative `/api/v1/*` URLs. Use hash links such as `/#/curriculum/ec-v01-u01` on the public site.

### Enable accounts and email

1. Production already runs Alembic revision `0004_placement_attempt`, with `ec_runtime` grants and the corrected chapters active. For a new database, apply the migrations and `scripts/grant_runtime.sql` after verifying the target. Keep `english_connection` out of Supabase Data API exposed schemas.
2. Set **`SUPABASE_URL`** to the HTTPS project origin, such as `https://PROJECT_REF.supabase.co`, and **`SUPABASE_PUBLISHABLE_KEY`** to the project's `sb_publishable_…` key in Vercel's runtime environment and the ignored local `.env` when needed. Use the same Supabase project as `DATABASE_URL`. FastAPI appends the Auth endpoint path. Verify that `/api/v1/account/config` returns the project origin and that the project's `/auth/v1/settings` responds. The app uses the publishable key.
3. Production Auth reports that email signup is enabled and confirmation is required. In the project dashboard, use the canonical website as the **Site URL** and allow the exact callback URLs `https://YOUR_HOST/?auth=confirm` and `https://YOUR_HOST/?auth=recovery`. Keep secure email change enabled and set the minimum password length to at least eight. [Supabase password auth](https://supabase.com/docs/guides/auth/passwords) · [Redirect URL settings](https://supabase.com/docs/guides/auth/redirect-urls)
4. Check the production SMTP provider and sender in the Supabase dashboard, then verify email delivery from the deployed website. The public Auth configuration does not verify the mail transport. Keep the Supabase links in the signup, recovery and email-change templates and disable link tracking for those messages. [SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp) · [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

Guests can keep learning when account configuration is absent. To import prior progress, sign in on the original browser and use **นำเข้าความคืบหน้า** on the Account page. Pending changes stay in the signed-in account's browser queue and retry when the device reconnects or the learner selects retry. Account pages read from the local account cache while offline.

The optional placement test starts at `/#/placement`. Each submitted or skipped question saves to the server. Signed-in learners can resume on another device and bring guest placement attempts into their account from the placement page on the original browser.

Set **`EC_AUDIO_STORE`** in Vercel to the HTTPS base URL of the project's public `curriculum-audio` bucket. Keep generation models, the local cache and Storage upload credentials in the private maintenance environment. Vercel's upload allowlist and function inclusions package `backend/data/review-index.json`, the pooler CA, the server-side placement bank and the placement audio directory.

The bundled review index matches the active revision of each corrected chapter. When publishing a future edition, regenerate it with `python -m scripts.review_index` using the project virtual environment from the private source checkout. FastAPI serves review sets when the bundled revision matches Supabase. Keep the private curriculum sources, backups and local environment files outside the deployment.

On the deployed website, open and refresh a chapter hash link, check a corrected answer and review set, and open `/#/placement`. Confirm 132 entries in `/api/v1/catalog` and a 404 for an unknown API path.

## Backups

Keep an independent private backup of the original `docs/chapter/` tree with paths and bytes intact. Compare the restored source hashes using the inventory script. Store the source backup and the database backup separately, outside Git.

Take a database dump with a `pg_dump` client compatible with the server version. Keep the dump private. For Supabase, use the locally verified database connection and backup method. This example saves the application schema, its version history, and its Alembic marker from the local container.

```powershell
docker exec english-connection-local pg_dump -U postgres -d english_connection_local -n english_connection -Fc -f /tmp/english_connection.dump
docker cp english-connection-local:/tmp/english_connection.dump local/english_connection.dump
```

Validate backup restoration in a fresh, separately named database first. Restore the corresponding Supabase Auth data before the learner foreign key, then restore the app schema and reapply reviewed role grants. Verify the Alembic marker and compare chapter IDs and published version hashes against the source inventory. Restore learner events and Auth subjects from the same backup point.

## Local storage cleanup

Stop local builds, test runners, and audio jobs before cleaning their outputs. Review specific paths before deleting files. The ignored `local/` directory holds backups, review evidence, private scripts, and generated files.

| Generated files | When to remove them |
| --- | --- |
| `.pytest_cache/`, `.ruff_cache/`, project Python `__pycache__/`, and `frontend/node_modules/.vite*/` | Clear tool caches when their processes are stopped. Keep `.venv/`, `frontend/node_modules/`, and `local/audio-venv/` for active development. |
| `frontend/dist/` and generated `.vercel/`, `frontend/dist/`, and `frontend/node_modules/` inside old `local/vercel-audio-*` staging folders | Remove completed build outputs after saving bundle reports and any unique staging scripts, configuration, or lockfiles. The normal frontend build recreates `frontend/dist/`. |
| Browser screenshots, videos, traces, and test results | Remove superseded captures and duplicate passing-run summaries after saving the reports and representative screenshots needed for review. Keep unresolved failure evidence and required test fixtures. |
| Pronunciation benchmark dependencies, downloaded models, and derived PCM | Remove these after recording the versioned inputs and saving results, fixture recordings, and reproduction scripts. See `local/openpronounce-evaluation/REPRODUCE.md` in the private workspace. |
| `local/audio-cache/tts-v1/` render entries | Keep unpublished renders and owner-review clips. For published assets, compare the MP3 and cue hashes with the bucket-specific upload receipts and confirm the publication completed. Keep `publish-receipts.sqlite`, publication reports, the approved `local/audio-samples/` gallery, and `local/audio-model/`. |

Hosted playback uses the public bucket URL in `EC_AUDIO_STORE`. A loopback database with `EC_AUDIO_STORE=local` serves from the project-root `audio/` directory. For a future offline publish, render the required cache with the [approved audio workflow](audio.md) before running the local publisher.

Keep `docs/chapter/`, source and migrations, required fixtures and models, environment files, private database and Auth backups, and audit results. Review any unexpected file individually.
