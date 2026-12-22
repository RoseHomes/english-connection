# English Connection

**[Visit the official website](https://english-connection-pink.vercel.app)**

English Connection is a Thai-language web application for learning English from A1 to B2. Six volumes teach vocabulary and grammar through bilingual explanations, examples, dialogues, and readings. Guided lessons reinforce the material through interactive exercises, chapter checkpoints, and review.

## Learning features

- **Guided lessons.** Work through explanations, vocabulary, examples, dialogues, readings, and exercises in the published chapters. Resume a lesson from the last saved step.
- **Skill libraries.** Browse vocabulary, grammar, reading, listening, speaking, writing, and dialogues by chapter. Practice dialogue replies or rehearse a role, and record and replay your voice alongside a reference clip.
- **Curriculum and placement.** Browse the six volumes or take an optional 40-question placement test for a recommended starting chapter and prerequisite lessons. Learners can choose any published chapter.
- **Interactive exercises and checkpoints.** Check answers, read explanations, compare open responses with reference answers, and see a recap after a checkpoint. Published lessons and practice are available to guests.
- **Flashcards and account progress.** Review saved vocabulary and mistakes with spaced repetition. Signed-in learners can synchronize lesson progress, bookmarks, review activity, and placement history across devices.
- **English audio.** Play American English recordings for supported vocabulary, examples, dialogues, readings, and listening exercises. Play dialogue turns in sequence or select an individual sentence in supported readings.

## Published content

Counts were checked on December 22, 2026 against the active database catalog, published media records, and existing verification reports.

- **Volumes and lessons.** Six volumes contain 132 chapters and 1,587 lessons.
- **Study records.** 4,470 contextual vocabulary senses refer to 2,505 lexical forms grouped by spelling and part of speech. The curriculum also includes 6,172 standalone examples, 663 dialogues, and 397 readings.
- **Exercises and review.** 27,528 exercises across 33 types, with 132 chapter checkpoints, 396 formative checkpoints, and 528 review sets. The separate placement bank contains 120 questions, of which each attempt presents 40.
- **Audio.** The 15,270 ready curriculum media references point to 11,003 distinct MP3s. Supabase Storage also holds 397 reading cue files. The API bundles 30 separate placement clips.

| Volume | Level | Chapters | Lessons | Exercises | Ready media references |
| --- | --- | ---: | ---: | ---: | ---: |
| 01 | A1 | 22 | 267 | 5,772 | 3,488 |
| 02 | A1–A2 | 22 | 264 | 5,176 | 2,889 |
| 03 | A2 | 22 | 264 | 4,265 | 2,358 |
| 04 | B1 | 22 | 264 | 4,098 | 2,157 |
| 05 | B1–B2 | 22 | 264 | 4,105 | 2,164 |
| 06 | B2 | 22 | 264 | 4,112 | 2,214 |

The table counts lesson, exercise, and media records in each chapter’s active revision. Multiple media references can use the same recording. Placement samples vocabulary, grammar, reading, and listening, and gives an internal course-entry estimate. Human-rated CEFR calibration remains outstanding. [Content audit](docs/content-audit.md) · [Placement test](docs/placement.md)

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Radix UI Dialog and Select, Lucide React, Supabase JS, IndexedDB via idb-keyval |
| Backend | Python, FastAPI, Pydantic, SQLAlchemy, Psycopg, Alembic |
| Data and authentication | PostgreSQL, Supabase Auth, Supabase Storage |
| Hosting and audio | One Vercel project for the frontend and API, Kokoro-82M with Kokoro ONNX and ONNX Runtime for audio generation |
| Development checks | Playwright, pytest, ESLint, Ruff |

## Architecture

The React frontend calls FastAPI through relative `/api/v1` URLs. FastAPI reads active chapter revisions from PostgreSQL and grades exercise and placement answers on the server. Chapters retain immutable revisions so published content, review sets, and learner history can refer to specific versions.

The browser signs in through Supabase Auth and sends its access token to FastAPI for account requests. IndexedDB queues study changes for synchronization when connectivity returns. Kokoro generates audio ahead of time. FastAPI checks the requested revision and redirects curriculum playback to Supabase Storage. [System architecture](docs/architecture.md) · [Database schema](docs/database-schema.md) · [English audio guide](docs/audio.md)

## Authentication and security

- **Email accounts.** Supabase Auth handles email and password sign-in, registration, email confirmation, and password recovery. A confirmed email is required to synchronize account data.
- **Password checks.** The frontend requires at least eight characters when registering or setting a new password. Supabase applies its configured Auth policy.
- **Account isolation.** FastAPI verifies the Supabase bearer token and confirmed email, then scopes study events and placement attempts to the verified account. PostgreSQL enforces row-level security on both tables. Guest placement attempts use an opaque browser cookie and can be imported after sign-in. [Database roles and transport](docs/database-schema.md#roles-and-transport) · [Placement persistence](docs/placement.md#persistence-and-limits)

## Project structure

| Path | Contents |
| --- | --- |
| `frontend/` | React application and Playwright tests |
| `backend/` | FastAPI application, migrations, review index, and placement data |
| `tests/` | Python tests |
| `docs/` | Setup guides, technical documentation, and verification reports |
| `scripts/` | Content import, audio generation, and verification tools |

## Getting started

Install **Node.js 22.x (22.12 or newer)**, npm, and **Python 3.13**. Local development requires a configured PostgreSQL database with published chapters. Use an existing database or follow the [local database setup](docs/architecture.md#local-setup-on-windows) to import the private curriculum sources.

From the repository root on macOS or Linux, start the API with `DATABASE_URL` set in the root `.env` or process environment.

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.lock
.venv/bin/python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000
```

In another terminal, start the frontend from the repository root.

```sh
cd frontend
npm ci
npm run dev
```

Leave `EC_API_ORIGIN` unset to use Vite’s local API proxy. Open the [local website](http://127.0.0.1:5173) or [interactive API documentation](http://127.0.0.1:8000/docs). For PowerShell commands and an isolated PostgreSQL setup, see the [local setup guide](docs/architecture.md#local-setup-on-windows).

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Server-only PostgreSQL connection string for the restricted runtime role. |
| `SUPABASE_URL` | Supabase project origin used for browser sign-in and API token verification. |
| `SUPABASE_PUBLISHABLE_KEY` | Public Supabase key. Set it with `SUPABASE_URL` to enable accounts. |
| `EC_AUDIO_STORE` | Public curriculum audio bucket URL, or `local` for a loopback database and local audio files. |
| `EC_API_ORIGIN` | Optional Vite development proxy target. Defaults to `http://127.0.0.1:8000`. |
| `VERCEL_FASTAPI_STATIC_CDN` | Vercel build flag for CDN promotion of compiled frontend assets. Set it to `1`. |
| `MIGRATION_DATABASE_URL` and `IMPORT_DATABASE_URL` | Server-only connections for private schema and content maintenance. |

Use an HTTPS Supabase project origin in production and keep database credentials out of browser configuration. From `frontend/`, run `npm run build` to compile the application. [Environment example](.env.example) · [Database guide](docs/database-schema.md) · [Deployment guide](docs/architecture.md#deploy-on-vercel) · [Testing guide](docs/final-audit.md#verification-commands)

## Project status

- **Implemented in the repository.** The six-volume curriculum, skill libraries, chapter checkpoints, placement test, spaced review, account synchronization, and audio playback are implemented in the frontend and backend.
- **Verified on the public site on December 22, 2026.** The official URL served the application shell. The public API listed 132 chapters, returned the corrected first chapter, and reported 15,270 ready media references. The study-event endpoint required sign-in. The existing release audit records placement grading, cross-device resume, account isolation, and hosted audio checks. [Official website](https://english-connection-pink.vercel.app) · [Release and verification record](docs/final-audit.md)

## Copyright and usage

**All rights reserved.** Copying, modification, redistribution, or commercial reuse of the project’s original materials requires permission from the copyright holder, subject to applicable law and GitHub’s terms. Third-party materials remain subject to their respective licenses.

- **English audio tools.** Curriculum audio was generated using Kokoro-82M v1.0 under Apache 2.0 and the MIT-licensed Kokoro ONNX wrapper. The model card contains upstream training-data attributions. [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) · [Kokoro ONNX license](https://github.com/thewh1teagle/kokoro-onnx/blob/main/LICENSE)
- **Fonts.** Inter and Noto Sans Thai are distributed under the SIL Open Font License 1.1. [Inter license](https://github.com/rsms/inter/blob/master/LICENSE.txt) · [Noto Sans Thai license](https://github.com/notofonts/thai/blob/main/OFL.txt)
