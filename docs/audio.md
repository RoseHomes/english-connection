# Audio, listening, and speaking

## Corpus and render estimate

The published edition has 132 chapters, 27,528 exercises, and 15,270 audio records. The offline plan maps them to 11,003 files, avoiding 4,267 duplicate renders (28%). The key binds the input and voice to the exact model, voice bank, rendering recipe, and versions of the audio libraries. Spelling, letter names, and selected vocabulary heteronyms use explicit pronunciations. Dialogue roles use different American English voices, and passages are rendered with sentence cues.

| Source request | Count |
| --- | ---: |
| Vocabulary words | 4,419 |
| Sentences | 4,506 |
| Spelling and spell-letters | 4,028 |
| Dialogue and dialogue turns | 1,672 |
| Reading | 396 |
| Natural mode | 103 |
| Time, number, letter name, minimal pair, and code | 146 |

The benchmark ran locally on an Intel Core i5-1135G7 with four CPU threads and 16 GB of RAM. The quantized model is roughly 92 MB, and the voice bank is 28 MB. Rendering uses mono 24 kHz, 48 kbps MP3. The representative benchmark projects about 6.2 hours of playable audio, approximately 134 MB of MP3s, and roughly 4–7 hours of CPU rendering. The hosted publisher verifies each object against the local bytes and reuses HTTPS connections across up to sixteen upload workers. Allow 160 MB for published media and cues and 1 GB of local working space for the models, tooling, and render cache. The [review manifest](../local/audio-samples/review.json) holds the measured sample durations and the specific estimate used for the sample review.

Generation has no provider fee. For a machine drawing 25–45 W over 4–7 hours, the render would use about 0.10–0.32 kWh. Hosting can fit within Supabase Free's 1 GB storage allowance when the organization has space available. Its separate 5 GB cached and 5 GB uncached monthly egress allowances are shared with other traffic. One hour of continuous audio uses about 22 MB before repeat traffic and protocol overhead. [Supabase pricing](https://supabase.com/pricing) and [egress quotas](https://supabase.com/kb/faqs/platform/egress-cost).

## Provider and assessment choices

| Option | Evaluation |
| --- | --- |
| Kokoro-82M v1.0 INT8 with Kokoro ONNX and ONNX Runtime | Selected for local review. Fixed American English voices provide consistent narration and distinct dialogue speakers. The CPU trial measured rendering and encoding on the development laptop. Listen to the connected speech, minimal pairs, letter names, and pauses before approving the recipe. The model card lists Apache 2.0 and training-data attributions. The wrapper is MIT. The three voice arrays in the pinned ONNX bundle match the original voice files in the Apache-licensed model repository byte for byte. [Kokoro model card and attribution](https://huggingface.co/hexgrad/Kokoro-82M), [voice catalog](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md), and [ONNX wrapper license](https://github.com/thewh1teagle/kokoro-onnx/blob/main/LICENSE). |
| Piper | A lightweight local CPU alternative with English voices and no metered generation. Voice cadence and accent depend on the model. The GPL-3.0-or-later engine and individual voice training-data provenance require separate review before choosing a voice. [Piper licensing](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md). |
| Google Cloud Text-to-Speech | Hosted voices offer a broad locale selection and need no local inference hardware. Voice-dependent character pricing, quota, and the provider relationship apply. Normalizing, compressing, and hosting the same curriculum clips would still have a storage cost. [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing) and [voice catalog](https://cloud.google.com/text-to-speech/docs/list-voices-and-types). |
| Web Speech and Whisper | Both are candidates for transcripts. Browser support varies and some Web Speech implementations use remote recognition. Whisper offers local English models with machine-dependent latency. Their transcripts give evidence of recognized words. Acoustic feedback such as phoneme accuracy needs an assessment model or human listener. [Web Speech support](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) and [Whisper models](https://github.com/openai/whisper#available-models-and-languages). |
| Azure Pronunciation Assessment | A candidate for scripted phoneme-level accuracy and fluency. Pricing follows Speech to Text with some scores billed separately. A production integration would send learner audio to Azure and would need consent and validation on Thai learners' English. [Assessment capabilities, pricing, and limitations](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/pronunciation-assessment-tool). |

The speaking workspace uses browser-local recording, reference playback, clip duration, and prompts to compare word stress, final sounds, and phrasing. It supports vocabulary, example sentences, reading shadowing, and role-by-role dialogue rehearsal. The two curriculum speaking prompts expose their sample responses and self-review guidance. The site displays no automatic pronunciation score.

## Owner review and publication

The review gallery is under ignored `local/audio-samples/index.html`. Open it in a browser and listen to the vocabulary and minimal-pair samples, dictation, full conversation, and both passages. The expandable reference text shows the source for each clip. `review.json` ties those files to the exact model and corpus plan. The command refuses to start bulk rendering or publishing without the approved manifest ID. A change to the curriculum, recipe, model bytes, or audio packages requires fresh samples and a new approval ID.

To recreate the review on Windows:

```powershell
python -m venv local/audio-venv
local/audio-venv/Scripts/python -m pip install -r requirements.lock
local/audio-venv/Scripts/python -m pip install --only-binary=:all: kokoro-onnx==0.6.1 onnxruntime==1.32.0 numpy==2.5.5 espeakng-loader==0.2.4 phonemizer==3.6.0 lameenc==1.9.0 miniaudio==1.73
New-Item -ItemType Directory -Force local/audio-model
curl.exe --fail --location --output local/audio-model/kokoro-v1.0.int8.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
curl.exe --fail --location --output local/audio-model/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
local/audio-venv/Scripts/python -m scripts.audio_generation inventory
local/audio-venv/Scripts/python -m scripts.audio_generation samples
```

The review used `model-files-v1.0`. The SHA-256 digests are `6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb` for the INT8 model and `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` for the voice bank. [Pinned upstream release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0).

After approval, render with the pinned launcher or pass the approved manifest ID to the batch command. Re-run the same command after a failure or interruption. A checksummed MP3 and its atomic completion metadata are the cache entry. The live terminal shows completion, failures, elapsed time, ETA, and render speed. Disk checkpoints are in `local/audio-cache/batch-progress.json`, retries and errors in `batch-errors.jsonl`, and the final validation totals in `batch-report.json`. One worker uses a cache at a time. Transient failures retry, failed items remain visible, and completed items are reused. Preserve or back up the cache to retain finished work.

```powershell
# Run the pinned, owner-approved local batch, or use the same command to resume.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run_audio_batch.ps1
```

For existing local PostgreSQL content, use `publish --target local --approve-samples $approvedId` and run the API with `EC_AUDIO_STORE=local`. For production, use `publish --target supabase --approve-samples $approvedId`. Set `EC_AUDIO_DATABASE_URL` to the private maintenance connection and `EC_AUDIO_CONFIRMED_DATABASE` to the target database name. The maintenance connection needs to read the chapter/version and media keys and update the five operational columns on media. The publisher checks all source hashes and published revisions before attaching assets, refuses to replace independently approved records, and verifies stored bytes before marking media ready.

For Supabase publication, configure a dedicated public-read bucket for delivered curriculum clips. Set `EC_AUDIO_UPLOAD_KEY` to a Supabase secret key (`sb_secret_…`) from **Project Settings → API Keys** in the ignored local `.env`. The publisher also accepts the project's legacy service-role key. The Storage API uses this credential to create objects. Keep public and authenticated client write policies closed. Supply its public base URL as `EC_AUDIO_STORE` to the publisher and application. The URL has the form `https://PROJECT_REF.supabase.co/storage/v1/object/public/curriculum-audio`. Keep the uploader credential in the offline environment. The runtime only needs SELECT on the existing `media.storage_key` column in addition to its current media grants. Apply the grant in [grant_runtime.sql](../scripts/grant_runtime.sql) before setting `EC_AUDIO_STORE`. This phase adds no schema migration. Use the existing private maintenance database connection for `EC_AUDIO_DATABASE_URL`. It also needs read access to `storage.buckets` and `storage.objects` for the final inventory verification.

Run `publish --target supabase --preflight --approve-samples $approvedId` to verify the full local cache and compare the existing active media records without uploading. Then run without `--preflight` to upload. The publisher uses immutable object names, verifies downloaded bytes, and records receipts in `local/audio-cache/publish-receipts.sqlite`. Re-running after interruption reuses the verified objects present in the same bucket. The publisher checks the full Storage inventory before writing database links. See `publish-supabase-progress.json` and `publish-supabase-report.json` in the same cache directory.

For a hosted playback check, start the local Vercel entry point using the transaction-pooler runtime URL and the public `EC_AUDIO_STORE` setting. Set `EC_BROWSER_URL` to that localhost origin and run the focused Playwright test with `EC_VERIFY_PUBLISHED_AUDIO=1`:

```powershell
npm.cmd --prefix frontend run test:e2e -- e2e/published-audio.spec.ts
```

Local playback uses range-capable file responses. Hosted playback redirects the browser to immutable object URLs after checking the current curriculum version and ready media row. Validate a real bucket object with an HTTP Range request and a reading-cues fetch after publication. Vercel handles the API redirects and content JSON without proxying curriculum media. The compiled React shell and assets provide a fallback for builders that skip CDN promotion. The function ships the 30 short placement clips under `backend/data/placement-audio/`. The larger curriculum MP3 collection, render cache, source curriculum and models stay outside the deployment bundle. [Vercel function limits](https://vercel.com/docs/functions/limitations) and [Supabase standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads).

## Files changed

- Offline generation and publication — `scripts/audio_recipes.py`, `scripts/audio_generation.py`, `scripts/publish_audio.py`, `scripts/grant_runtime.sql`, and `scripts/verify_content.py`.
- Runtime media and curriculum projections — `backend/media.py`, `backend/api.py`, and `backend/library.py`.
- Browser audio and speaking — `frontend/src/AudioPlayer.tsx`, `SpeakingPractice.tsx`, `LearningContent.tsx`, `Libraries.tsx`, `Study.tsx`, `Practice.tsx`, `Flashcards.tsx`, `DailyReview.tsx`, `api.ts`, and `style.css`.
- Verification — `tests/test_audio.py`, `tests/test_postgres.py`, `frontend/e2e/media.spec.ts`, and `frontend/e2e/exercises.spec.ts`.
- Setup and documentation — `.env.example`, `README.md`, `docs/architecture.md`, and this runbook.

## Verification status

Read-only production verification matched all 132 chapter revisions and 27,528 exercises. After publication, all 15,270 active media records were ready and joined to existing Storage objects. PostgreSQL integration used a separate disposable database and covered the managed media attachment, range responses, version checks, redirect, and grading. Fixture tests exercised failed renders and uploads, cache reuse, and duplicate object verification.

The final integrity audit decoded all 11,003 planned MP3s and checked all 397 cue manifests against their sentences and decoded durations. The production mapping audit matched all 15,270 source IDs, text hashes, voices and recipe keys. The 11,400 Storage object lengths and ETags matched the locally verified bytes, including 26 representative downloads over the public endpoint. The new editorial source revisions keep the spoken text and rendering inputs, so the local publication check reused verified audio.

The closure check downloaded the two clips flagged by the offline recognizer and confirmed that both match the approved cache bytes. Targeted recognition found the intended name among its alternatives. The isolated minimal pair remained inconclusive and was retained for owner listening. The three activated chapter revisions reused 705 ready bindings after source and Storage checks. Speaking practice continues to use browser recording and reference comparison.

After publication, the complete Chrome suite against the local Vercel entry point passed 52 browser tests, including actual hosted vocabulary, examples, dialogue, reading cues, listening grading, and speaking record-and-replay. The suite also covered mobile-sized playback, media permission errors, and the full curriculum exercise matrix. The email signup and recovery journey was skipped because Mailpit was unavailable. Account synchronization and row-level isolation passed in the PostgreSQL suite. The production `curriculum-audio` bucket was provisioned with public reads, a 1 MiB object limit, and an MP3/JSON MIME allowlist. Public browser roles have no object-write policy. The existing runtime role can read `media.storage_key`. The production bucket contains 11,003 verified MP3s and 397 verified cue objects totaling 139,272,206 bytes. All 15,270 media requests across 132 chapters reference the expected assets, and all 5,432 audio-dependent exercises have a ready media reference. The resume used all existing verified receipts before the database link transaction.

Set the public runtime value below on Vercel when deploying this working tree:

```text
EC_AUDIO_STORE=https://jemmlrguhixiyjwotjhg.supabase.co/storage/v1/object/public/curriculum-audio
```
