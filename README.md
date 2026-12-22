# English Connection

A Thai-first English course spanning A1–B2. Six volumes contain **132 chapters, 1,587 lessons, 27,528 exercises across 33 formats, and 15,270 media references**. Learners can work through guided lessons, browse the skill libraries, practice with flashcards and spaced review, record and compare their speech, or take chapter checkpoints. The optional 40-question placement test recommends a starting chapter and prerequisites. Guests can study immediately. Verified Supabase accounts synchronize study progress, bookmarks, mistakes, review and placement history across devices.

- [Content audit](docs/content-audit.md)
- [Architecture and database plan](docs/architecture.md)
- [Database schema and role inventory](docs/database-schema.md)
- [Redesign, exercise coverage, and verification](docs/ui-redesign.md)
- [Audio technology, sample review, and publication](docs/audio.md)
- [Placement test and curriculum alignment](docs/placement.md)
- [Release and verification record](docs/final-audit.md)

## Stack and layout

| Area | Versions and files |
| --- | --- |
| Web | React and React DOM 19.3.1, TypeScript 5.9.3, Vite 7.3.8, Supabase JS 2.120.1, and idb-keyval 6.3.0. Source is in `frontend/src/`. |
| API and database | Python 3.13, FastAPI 0.168.0, Starlette 1.10.0, SQLAlchemy 2.0.59, psycopg 3.3.10, Pydantic 2.14.4, Alembic 1.20.1, and production PostgreSQL 17.12. Runtime modules are in `backend/`, migrations in `backend/migrations/`, and packaged review and placement data in `backend/data/`. |
| Tooling | The verified local toolchain used Python 3.13.3, Node 22.15.0, npm 10.9.2, Uvicorn 0.56.0, and Playwright 1.66.0. Backend tests are in `tests/` and browser tests in `frontend/e2e/`. |
| Content and media | The private chapter sources are in `docs/chapter/`. Maintenance tools in `scripts/` import chapter revisions and generate, audit, and publish media. Curriculum audio is served by Supabase Storage. Placement clips ship with the API. |

The lockfiles are `frontend/package-lock.json` and `requirements.lock`. FastAPI grades using the active curriculum revision. The browser stores display preferences and a retryable study-sync queue in local storage and IndexedDB. Placement grading, attempt ownership, and progress through an assessment are server-side.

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
| Output Directory | Leave the override off. The FastAPI integration publishes `frontend/dist` to the CDN. |
| Functions | Fluid compute enabled, region `bom1` (Mumbai), configured in `vercel.json` |

Add **`DATABASE_URL`** as a sensitive Production environment variable. In Supabase, open **Connect → Transaction pooler** and use that host, port `6543`, and database. Use the existing restricted username `ec_runtime.<project-ref>` and its URL-encoded password. Give Preview its own variable if preview builds should serve database-backed requests. Omit any developer-machine certificate path. The deployment entry point enforces `verify-full` TLS using the current pooler's public CA in `backend/data/supabase-ca.crt`, disables prepared statements and caps the client pool at one connection per function instance. Refresh the bundled certificate from Supabase's SSL configuration when the pooler CA changes. Keep `MIGRATION_DATABASE_URL` and `IMPORT_DATABASE_URL` in the private maintenance environment.

The validation connection used hostname-verified TLS to the pooler. PostgreSQL reported the pooler's database connection as unencrypted. The project owner can enable **Enforce SSL on incoming connections** in Supabase **Database → Settings → SSL Configuration** if encryption is required on both segments. Supabase restarts the database when applying this setting. [Supabase pooler TLS guidance](https://supabase.com/kb/troubleshooting/pg_stat_ssl-shows-ssl-false-when-connecting-via-the-connection-pooler-59edc3)

Set the Vercel build variable **`VERCEL_FASTAPI_STATIC_CDN`** to **`1`** in each deployed environment. This enables the Python builder's CDN promotion where supported. The deployment bundle includes the compiled React files so FastAPI can serve the HTML and assets from the same origin. The browser calls relative `/api/v1/*` URLs. Existing hash links continue to work and direct paths such as `/curriculum/ec-v01-u01` open the same chapter.

### Enable accounts and email

1. Production already runs Alembic revision `0004_placement_attempt`, with `ec_runtime` grants and the corrected chapters active. For a new database, apply the migrations and `scripts/grant_runtime.sql` after verifying the target. Keep `english_connection` out of Supabase Data API exposed schemas.
2. Set **`SUPABASE_URL`** to the HTTPS project origin, such as `https://PROJECT_REF.supabase.co`, and **`SUPABASE_PUBLISHABLE_KEY`** to the project's `sb_publishable_…` key in Vercel's runtime environment and the ignored local `.env` when needed. Use the same Supabase project as `DATABASE_URL`. FastAPI appends the Auth endpoint path. Verify that `/api/v1/account/config` returns the project origin and that the project's `/auth/v1/settings` responds. The app uses the publishable key.
3. Production Auth reports that email signup is enabled and confirmation is required. In the project dashboard, use the canonical website as the **Site URL** and allow the exact callback URLs `https://YOUR_HOST/?auth=confirm` and `https://YOUR_HOST/?auth=recovery`. Keep secure email change enabled and set the minimum password length to at least eight. [Supabase password auth](https://supabase.com/docs/guides/auth/passwords) · [Redirect URL settings](https://supabase.com/docs/guides/auth/redirect-urls)
4. Check the production SMTP provider and sender in the Supabase dashboard, then verify email delivery from the deployed website. The public Auth configuration does not verify the mail transport. Keep the Supabase links in the signup, recovery and email-change templates and disable link tracking for those messages. [SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp) · [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

Guests can keep learning when account configuration is absent. To import prior progress, sign in on the original browser and use **นำเข้าความคืบหน้า** on the Account page. Pending changes stay in the signed-in account's browser queue and retry when the device reconnects or the learner selects retry. Account pages read from the local account cache while offline.

The optional placement test starts at `/placement`. Each submitted or skipped question saves to the server. Signed-in learners can resume on another device and bring guest placement attempts into their account from the placement page on the original browser.

Set **`EC_AUDIO_STORE`** in Vercel to the HTTPS base URL of the project's public `curriculum-audio` bucket. Keep generation models, the local cache and Storage upload credentials in the private maintenance environment. Vercel's upload allowlist and function inclusions package `backend/data/review-index.json`, the pooler CA, the server-side placement bank and the placement audio directory.

The bundled review index matches the active revision of each corrected chapter. When publishing a future edition, regenerate it with `python -m scripts.review_index` from the private source checkout. FastAPI serves review sets when the bundled revision matches Supabase. Keep the private curriculum sources, backups and local environment files outside the deployment.

On the deployed website, open and refresh a direct chapter link, check a corrected answer and review set, and open `/placement`. Confirm 132 entries in `/api/v1/catalog` and a 404 for an unknown API path.

## Local setup on Windows

Verified with Python 3.13.3, Node 22.15.0, npm 10.9.2, Docker Engine 29.7.2, PostgreSQL 17, and installed Chrome. Keep your private files under `docs/chapter/` and your connection values in a root `.env` or process environment. Use `.env.example` as the reference for Supabase connection variables.

1. Install the locked dependencies.

   ```powershell
   python -m venv .venv
   .venv/Scripts/python -m pip install -r requirements.lock
   npm.cmd --prefix frontend ci
   ```

2. Inventory and validate the supplied files. A dry run requires no database.

   ```powershell
   python -m scripts.inventory --output local/inventory.json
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

   If you already provisioned `ec_runtime` on this local instance, run just the grants command. The non-loopback connection path requires TLS. For a configured Supabase target, follow the inspection and migration review procedure in the [architecture plan](docs/architecture.md).

5. Run the backend and frontend in separate terminals. The default frontend proxy forwards same-origin `/api` requests to port 8000. `EC_API_ORIGIN` is a Vite development-server setting for a different local backend address. If using a different private source edition, regenerate the bundled index after publishing it.

   ```powershell
   $env:DATABASE_URL = 'postgresql+psycopg://ec_runtime@127.0.0.1:55439/english_connection_local'
   .venv/Scripts/python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000
   ```

   ```powershell
   npm.cmd --prefix frontend run dev
   ```

   Open http://127.0.0.1:5173. With Supabase configured in the root `.env`, start Uvicorn without the local Docker `DATABASE_URL` override above.

   The published catalog has 15,270 ready media references. Enable hosted playback locally by setting the public Supabase bucket URL in `EC_AUDIO_STORE`. For offline generation and storage setup, see [Audio, listening, and speaking](docs/audio.md). Microphone clips are temporary and stay in the browser.

## Verification

The release record contains 37 passing Python tests, 7 frontend unit tests, 56 browser tests and 2 compiled-entry-point smoke tests. The closure check covered only the three activated revisions, their review sets and media, and the deployment allowlist and build. [Release and verification record](docs/final-audit.md)

```powershell
.venv/Scripts/python -m ruff check backend scripts tests
.venv/Scripts/python -m pytest
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run test
npm.cmd --prefix frontend run test:e2e
```

The browser tests use installed Chrome and expect the running frontend, FastAPI, and the imported real first two chapters. Set `EC_BROWSER_URL` to test a different origin, such as a local production smoke server. In a private checkout with `docs/chapter/`, set `EC_EXPECT_COMPLETE=1` to include the complete curriculum and one real instance of each exercise type.

For a production-style smoke test, install `requirements.lock` for the local Uvicorn runner and build the frontend. Export the **transaction-pooler** `DATABASE_URL` in the shell, then run `.venv/Scripts/python -m uvicorn backend.vercel:app --host 127.0.0.1 --port 8080`. This serves the compiled files and API on port 8080 without Vite's development proxy.

The PostgreSQL tests require a separate migrated database whose name ends in `_test`. They use synthetic records. Set `TEST_DATABASE_URL` to its migration-role URL and `TEST_RUNTIME_DATABASE_URL` to its restricted runtime URL. For learner foreign key tests, initialize the Supabase Auth schema in the isolated database before migrating. Missing test URLs cause the relevant integration tests to skip.

Run `.venv/Scripts/python -m scripts.editorial_audit` to generate six private per-volume ledgers and source hashes. Run `local/audio-venv/Scripts/python -m scripts.audit_audio` to verify every cache asset against the pinned audio recipe and decode each MP3. The default reports live in ignored `local/final-audit/`.

For the real Auth browser test, point `EC_BROWSER_URL` at a running app backed by an isolated Supabase Auth and PostgreSQL instance with the curriculum imported, and set `EC_TEST_MAILPIT` to its Mailpit HTTP origin. The test creates randomized accounts and follows actual signup and recovery email links. Use a disposable mail sink and Auth instance for this test.

## Supabase-backed development

Use separate migration, import, and runtime URLs in the ignored root `.env`. Inspect the endpoint and credentials locally, verify hostname and TLS with the Supabase CA, and review the offline SQL before applying any future migration. The two grants scripts assume the schema owner has provisioned dedicated logins. Start FastAPI without a process-level database override to use `DATABASE_URL` from the root `.env`. Run `python -m scripts.verify_content --report local/content-verification.json` for a read-only comparison of the active database and local source.

## Backups

Keep an independent private backup of the original `docs/chapter/` tree with paths and bytes intact. Compare the restored source hashes using the inventory script. Store the source backup and the database backup separately, outside Git.

Take a database dump with a `pg_dump` client compatible with the server version. Keep the dump private. For Supabase, use the locally verified database connection and backup method. This example saves the application schema, its version history, and its Alembic marker from the local container.

```powershell
docker exec english-connection-local pg_dump -U postgres -d english_connection_local -n english_connection -Fc -f /tmp/english_connection.dump
docker cp english-connection-local:/tmp/english_connection.dump local/english_connection.dump
```

Validate backup restoration in a fresh, separately named database first. Restore the corresponding Supabase Auth data before the learner foreign key, then restore the app schema and reapply reviewed role grants. Verify the Alembic marker and compare chapter IDs and published version hashes against the source inventory. Restore learner events and Auth subjects from the same backup point.

## Known limitations

Placement estimates recognition and comprehension for course entry. The estimate has no human-rated CEFR calibration. Speaking practice uses reference audio and browser-local recording and replay. Curriculum loads and placement submissions need a connection. Owner-led language and listening checks continue during use. When a saved study step references a previous chapter revision, the app opens the chapter so the learner can choose where to resume. Prior study events and revisions remain available.

