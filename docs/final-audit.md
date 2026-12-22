# Final completion audit

Production Supabase runs revision `0004_placement_attempt` with the three corrected curriculum revisions active. The working tree contains the matching review index and Vercel release files. The owner handles the application deployment and contextual language and listening review during use.

| Phase | Verified result |
| --- | --- |
| Database | Production advanced from `0003_learning_events` to `0004_placement_attempt`. The application and Auth archives passed isolated restores first. Three placement indexes, seven validated placement constraints, forced row-level security and limited column grants were verified. |
| Curriculum | All 132 source chapters and 57,169 chapter and collection records were screened. The three corrected revisions are active on Supabase. They contain two grammar explanation edits, 116 accepted-answer fixes and four reading passage links. Previous revisions remain available. |
| Placement | Validated the structure and lesson mapping of all 120 questions and decoded all 30 listening assets. Simulated profiles covered A1, A2, B1 and B2, omissions and inconsistent answers. A 40-item production smoke attempt covered grading, guest import, cross-device resume, account isolation and an overridden starting chapter. Retakes and history were verified in Chrome against isolated PostgreSQL. |
| Audio | The original audit decoded 11,003 MP3s and checked 397 cue manifests, 15,270 live mappings and 11,400 hosted objects. Closure reused 705 unchanged, ready media bindings in the revised chapters and checked the two flagged objects against their approved bytes. |
| Learning experience | Walked the first-time path from course entry through explanations, practice and review. Inspected placement, study, the skill libraries, speaking, writing, spaced review, saved items, statistics, and the two account journeys. Fixed four reading questions that opened without their passage and the repeated visible prompt on fill-in-the-blank exercises. |
| UI and accessibility | Captured 416 states at 1440, 768 and 390 pixels in both themes, including all 33 exercise types and the account forms. The capture harness reported zero horizontal overflow, clipped action groups or page errors. Checked 12 follow-up captures after the reading and fill-in-the-blank fixes. Separate placement screenshots and eight automated accessibility scans cover the introduction, question, listening and results states. |
| Security | Verified Auth identities, owner restrictions, private answer projections, request validation, idempotent retries and conflicting concurrent submissions. Corrected the local Auth origin and used two confirmed test accounts for the production smoke test. The private test accounts and records were cleaned up. |
| Performance | Moved the optional placement page out of the initial JS chunk and reduced the columns read for placement history. Measured the compiled application locally, the FastAPI path to the hosted database, actual Auth-verified submissions and hosted audio range requests. |
| Regression | 37 Python tests, 7 frontend unit tests, 56 browser tests and 2 compiled-entry-point smoke tests passed with zero failures or skips in the final runs. An earlier placement history query failed after a projection change. The fix was verified in the PostgreSQL, live Supabase and browser runs. The full browser run used isolated GoTrue and Mailpit. Ruff, ESLint, TypeScript, `pip check` and the Vite production build passed. The locked Python and npm dependency scans reported zero known advisories at audit time. |
| Documentation | Updated setup, deployment variables, backup and restoration, schema, audio verification, scoring and known limitations. The local checklist links the detailed evidence. |

## Source coverage and corrections

The six volume ledgers include each item's chapter ID, stable record ID, content SHA-256, checked text-field count, candidate findings and review status. Coverage includes 1,587 lessons, 27,528 exercises, 4,470 vocabulary senses, 6,172 examples, 663 dialogues, 397 readings, 396 formative checkpoints, 132 aggregate checkpoints and 528 review sets. The ledger also traverses the chapter metadata, prerequisite links, the 26 alphabet records and the 15,270 audio requests. Aggregate checkpoints are embedded in the chapter records. The source inventory and per-file hashes are in `local/final-audit/content-inventory.json`. Each changed file's old and new hash is recorded in `local/final-audit/editorial-corrections.json`.

The exhaustive automated pass checked literal answer and passage consistency, spelling and usage candidates, visible duplicates, exercise links, exercise ordering, lesson explanations, recording references and source constraints. Review of flagged code dictation confirmed the spoken case instructions and digits matched their keys. Flagged grammatical distractors were deliberate. The ledgers distinguish this screening from contextual bilingual review. The absence of remaining automated candidates does not establish translation naturalness, semantic accuracy, difficulty alignment or comprehensive alternative-answer coverage for every record.

| Corrected chapter | Changes |
| --- | --- |
| `ec-v01-u01` | Linked four existing comprehension items to their uniquely matched published passages. |
| `ec-v01-u11` | Accepted Thai numeral forms on 32 digit-answer listening items. |
| `ec-v01-u17` | Accepted equivalent numeric time formats on 48 items and valid quarter-hour or apostrophe variants on 36 items. Clarified two Thai lesson explanations. |

The 116 answer edits add 188 explicit alternatives. All references and record IDs remain stable, and no spoken text changed. Alternative answers and the primary reference use the same server-side normalization and stay private until grading. The time explanations follow the established quarter-hour terminology. [Cambridge Grammar time reference](https://dictionary.cambridge.org/grammar/british-grammar/time)

## Backup, authentication and release sequence

The production backup used hostname-verified TLS and PostgreSQL 17. The application schema archive contains curriculum, learner events and the version marker. The companion Auth archive is protected with separate local access controls. The application restore reproduced 132 chapters, 1,587 lessons, 27,528 activities and 15,270 ready media records at revision `0003_learning_events`. The Auth archive restored in a network-disabled database backed by temporary memory storage. Keep the archives private and retain a separate copy of Storage objects when planning a larger disaster recovery. [PostgreSQL archive restore](https://www.postgresql.org/docs/17/app-pgrestore.html) · [Supabase backup scope](https://supabase.com/docs/guides/platform/backups)

The local `SUPABASE_URL` contains the project origin. The hosted Auth settings endpoint confirmed that the email provider and signups are enabled and email confirmation is required. Live smoke testing used temporary confirmed accounts. Signup confirmation, recovery, logout and cross-device study sync also passed against isolated GoTrue and Mailpit. SMTP transport and delivery remain owner deployment checks because the public endpoint exposes neither and the project Management API credentials were unavailable.

The three editorial revisions were imported through the canonical source pipeline. Activation used one transaction to copy 705 ready media bindings with identical source IDs, source payloads and text hashes, then switch all three publication pointers. The prior chapter versions and learner events were preserved for rollback or historical progress. The local compiled entry point was checked against production Supabase with the matching bundled review index. An already-deployed build can omit the changed chapters' review sets until its bundled index matches. The app opens the chapter if a saved step references an older revision. See the [import and publication workflow](architecture.md) and [audio procedure](audio.md).

## Measured performance

Warm API requests were measured from a local FastAPI process configured like the Vercel entry point, using the actual Supabase project. Browser results came from five cold loads per profile of the compiled build on loopback, with the mobile profile limited to 150 ms latency, 200 kB/s download and 4× CPU slowdown.

| Measurement | Median | 95th percentile |
| --- | ---: | ---: |
| Catalog, 12 calls | 439 ms | 510 ms |
| A1 chapter, 12 calls | 719 ms | 743 ms |
| B2 chapter, 12 calls | 722 ms | 738 ms |
| A1 vocabulary, 12 calls | 625 ms | 637 ms |
| Guest placement history, 12 calls | 629 ms | 650 ms |
| Signed-in placement submission, 37 calls | 810 ms | 901 ms |
| Hosted audio byte-range response, 10 calls | 33 ms | 505 ms |

The initial JavaScript entry chunk went from 474,607 to 455,245 bytes, or from 144,031 to 139,623 bytes with gzip. The placement page now loads a separate 19,800-byte chunk on entry. Desktop median first contentful paint was 448 ms. The throttled mobile median was 3,424 ms, and the placement introduction became ready after 5,545 ms. These are lab measurements. Curriculum and placement submissions require connectivity. The study synchronization queue retries pending events after reconnecting.

## Closure checks and owner handoff

- The activation check compared the three staged revisions to their exact canonical source and previous revisions. Runtime checks used production Supabase to verify three chapter versions, 12 review sets, four reading passages, both corrected explanations, representative grading and protected answer fields. Targeted range and cue requests verified the affected media delivery path.
- The two flagged hosted MP3s matched the approved local bytes and source recipes. The name appeared in both the constrained transcript and the unconstrained recognizer's alternatives. The minimal-pair clip still yielded inconsistent recognition, so the approved clip was retained for owner listening. Contextual language review likewise stays with the owner during use.
- Placement is an internal recommendation based on four measured skills. Human-rated calibration remains outstanding.
- Vercel's upload allowlist includes the private placement data and 30 audio files. The targeted production rebuild passed. The owner handles commit, push, deployment, and confirmation and recovery email delivery on the deployed website.

## Implementation and evidence

- Placement implementation and tests are in `backend/placement.py`, `backend/placement_api.py`, `frontend/src/Placement.tsx`, `tests/test_placement.py` and `frontend/e2e/placement.spec.ts`. Server configuration, registration and grants are in `backend/api.py`, `backend/db.py`, `backend/learning.py`, the Alembic revision, `scripts/grant_runtime.sql` and `vercel.json`.
- Editorial changes affect the three private canonical JSON files, `backend/content.py`, `backend/api.py`, `scripts/import_content.py`, `backend/data/review-index.json`, practice and study feedback and the related tests.
- Reproducible audit commands are in `scripts/editorial_audit.py` and `scripts/audit_audio.py`. Local database, media, test, performance and UI evidence is under `local/final-audit/`. These ignored files are for private maintenance.

## Verification commands

Use these commands from the repository root after completing the [local setup](architecture.md#local-setup-on-windows).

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

No application deployment, push or commit was performed during the audit.
