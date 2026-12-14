# English Connection

A Thai-first workspace for the source curriculum. React and Vite serve the interface, and FastAPI serves study content and grades exercises using PostgreSQL. Learners can resume lessons, browse the curriculum and skill libraries, complete practice and checkpoints, and save material for review. Preferences, bookmarks, step visits, and recent attempts are scoped to this browser.

- [Content audit](docs/content-audit.md)
- [Architecture and database plan](docs/architecture.md)
- [Database schema and role inventory](docs/database-schema.md)
- [Redesign, exercise coverage, and verification](docs/ui-redesign.md)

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

Set the Vercel build variable **`VERCEL_FASTAPI_STATIC_CDN`** to **`1`** in each deployed environment. This enables the Python builder's CDN promotion for the compiled React app. Vercel serves it on the same origin as the FastAPI function. The browser calls relative `/api/v1/*` URLs. Existing hash links continue to work and direct paths such as `/curriculum/ec-v01-u01` open the same chapter. Published content and server-side grading use Supabase. Browser progress remains local to the deployment origin.

The read-only `backend/data/review-index.json` is a deployment input. It contains chapter revisions, review notes, and exercise IDs. When publishing a new curriculum edition, run `python -m scripts.review_index` from a private checkout with the source chapters and include the refreshed index with the application. The production build uses the bundled index and FastAPI serves a review set only when its revision matches Supabase.

After the first deployment, open a chapter directly, refresh it, and submit an answer. Check that `/api/v1/catalog` returns JSON with 132 chapters and that an unknown `/api/v1/*` route returns 404. Git and Vercel ignore the private source, backups, and local environment files. The public CA and derived review index must be included in the repository.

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

   The published catalog currently has pending media. For an independently approved future asset, the playback adapter requires a published `ready` media record and an existing file at `audio/<version>/<audio_id>.<mp3|ogg|wav|m4a>`. FastAPI serves it through a version-checked same-origin endpoint. The audio directory is ignored. Local speaking recordings are temporary and use browser microphone permissions.

## Verification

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

The PostgreSQL tests require a separate migrated database whose name ends in `_test`. They write only synthetic records to it and use unique IDs on each run. Set `TEST_DATABASE_URL` to its migration-role URL. To exercise privilege checks, also grant `ec_runtime` access in that database using the grants script and set `TEST_RUNTIME_DATABASE_URL` to its runtime-role URL. Missing test URLs cause the relevant integration tests to skip.

## Supabase-backed development

Use separate migration, import, and runtime URLs in the ignored root `.env`. Inspect the endpoint and credentials locally, verify hostname and TLS with the Supabase CA, and review the offline SQL before applying any future migration. The two grants scripts assume the schema owner has provisioned dedicated logins. Start FastAPI without a process-level database override to use `DATABASE_URL` from the root `.env`. Run `python -m scripts.verify_content --report local/content-verification.json` for a read-only comparison of the active database and local source.

## Backups

Keep an independent private backup of the original `docs/chapter/` tree with paths and bytes intact. Compare the restored source hashes using the inventory script. Store the source backup and the database backup separately, outside Git.

Take a database dump with a `pg_dump` client compatible with the server version. Keep the dump private. For Supabase, use the locally verified database connection and backup method. This example saves the application schema, its version history, and its Alembic marker from the local container.

```powershell
docker exec english-connection-local pg_dump -U postgres -d english_connection_local -n english_connection -Fc -f /tmp/english_connection.dump
docker cp english-connection-local:/tmp/english_connection.dump local/english_connection.dump
```

Validate backup restoration in a fresh, separately named database first. Copy the dump into the restore container, then run `pg_restore --exit-on-error --no-owner --no-privileges --dbname <fresh-database> /tmp/english_connection.dump`. Reapply reviewed role grants, verify the Alembic marker, and compare chapter IDs and published version hashes against the source inventory. When account-based learning is added, capture the learner store and the related Supabase Auth backup as part of recovery.

