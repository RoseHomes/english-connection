"""Generate approved curriculum audio offline and attach it to existing media rows."""
import argparse
import collections
import html
import json
import random
import sqlite3
import sys
import time
from pathlib import Path

from backend.content import ADAPTER_VERSION
from scripts.audio_batch import BatchProgress, mp3_validator
from scripts.audio_recipes import (
    BITRATE,
    RECIPE,
    KokoroRenderer,
    atomic_write,
    digest_bytes,
    digest_file,
    inventory,
    json_bytes,
    model_fingerprint,
    plan,
    sample_selection,
)

ASSET_NAMESPACE = "tts-v1"


def asset_path(root, key, extension):
    return root / ASSET_NAMESPACE / f"{key}.{extension}"


def retry(action, on_retry=None):
    for attempt in range(3):
        try:
            return action()
        except (OSError, ValueError, RuntimeError) as error:
            if attempt == 2:
                raise
            if on_retry:
                on_retry(attempt + 1, error)
            time.sleep(2 ** attempt)


def read_cache(root, key, validator=None):
    audio = asset_path(root, key, "mp3")
    try:
        metadata = json.loads(asset_path(root, key, "json").read_bytes())
        if (metadata["key"] != key or metadata["bytes"] != audio.stat().st_size or metadata["seconds"] <= 0
                or not isinstance(metadata["cues"], list)):
            return None
        if validator:
            payload = audio.read_bytes()
            if metadata["sha256"] != digest_bytes(payload):
                return None
            validator(payload, metadata)
        elif metadata["sha256"] != digest_file(audio):
            return None
        return metadata
    except (OSError, KeyError, TypeError, ValueError):
        return None


def generate(root, key, clip, renderer, *, validator=None, on_retry=None, use_cache=True):
    if use_cache:
        saved = read_cache(root, key, validator)
        if saved:
            return saved

    def render():
        try:
            payload, metadata = renderer.render(clip)
        except Exception as error:
            # Native ONNX errors are provider-specific exception classes.
            raise RuntimeError(str(error)) from error
        if validator:
            validator(payload, metadata)
        metadata.update(key=key, sha256=digest_bytes(payload), bytes=len(payload))
        # The manifest is the completion marker. An interrupted or corrupt asset is regenerated.
        atomic_write(asset_path(root, key, "mp3"), payload)
        atomic_write(asset_path(root, key, "json"), json_bytes(metadata))
        return metadata

    return retry(render, on_retry)


def grouped(requests, fingerprint):
    result = collections.defaultdict(list)
    for request in requests:
        result[request.clip.key(fingerprint)].append(request)
    return result


def estimate(groups, metadata):
    def bucket(clip):
        if clip.cues:
            return "passage"
        if clip.phonemes and "," in clip.parts[0]:
            return "letters"
        if len(clip.parts[0].split()) <= 3:
            return "short"
        return "sentence"

    def units(clip):
        if clip.cues:
            return max(1, sum(len(part.split()) for part in clip.parts))
        if clip.phonemes:
            return max(1, clip.parts[0].count(",") + 1)
        return max(1, len(clip.parts[0].split()))

    pools = collections.defaultdict(list)
    for key, rows in groups.items():
        pools[bucket(rows[0].clip)].append((key, units(rows[0].clip)))
    if metadata is None:
        rng = random.Random(43)
        return [key for pool in pools.values() for key, _ in rng.sample(pool, min(5, len(pool)))]
    seconds = runtime = 0
    for pool in pools.values():
        measured = [(metadata[key], weight) for key, weight in pool if key in metadata]
        scale = sum(weight for _, weight in pool) / sum(weight for _, weight in measured)
        seconds += scale * sum(item["seconds"] for item, _ in measured)
        runtime += scale * sum(item["generation_seconds"] for item, _ in measured)
    return {"audio_hours": round(seconds / 3600, 2), "render_hours": round(runtime / 3600, 2),
            "storage_mb": round(seconds * BITRATE / 8000, 1), "measured_clips": len(metadata)}


def samples(args, requests, groups, fingerprint, approval):
    renderer = KokoroRenderer(args.model, args.voices, args.threads)
    metadata = {}
    entries = []
    dialogue = bytearray()
    dialogue_text = []
    dialogue_seconds = 0
    for label, request in sample_selection(requests).items():
        key = request.clip.key(fingerprint)
        item = generate(args.cache, key, request.clip, renderer)
        metadata[key] = item
        payload = asset_path(args.cache, key, "mp3").read_bytes()
        atomic_write(args.samples / (label + ".mp3"), payload)
        if label.startswith("dialogue-"):
            dialogue.extend(payload)
            dialogue_text.append(request.text)
            dialogue_seconds += item["seconds"]
        if item["cues"]:
            atomic_write(args.samples / (label + ".json"), json_bytes(item["cues"]))
        entries.append({"sample": label, "chapter": request.chapter, "source_id": request.id,
                        "voice": request.clip.voice, "key": key, "sha256": item["sha256"],
                        "seconds": item["seconds"], "text": request.text})
        print(f"{label}: {item['seconds']:.2f}s audio", flush=True)
    if dialogue:
        atomic_write(args.samples / "conversation.mp3", bytes(dialogue))
        entries.insert(0, {"sample": "conversation", "chapter": next(row["chapter"] for row in entries
                                                                     if row["sample"].startswith("dialogue-")),
                           "voice": "Dialogue voices", "sha256": digest_bytes(dialogue),
                           "seconds": dialogue_seconds, "text": "\n".join(dialogue_text)})
    for key in estimate(groups, None):
        metadata[key] = generate(args.cache, key, groups[key][0].clip, renderer)
    stats = estimate(groups, metadata)
    manifest = {"approval": approval, "fingerprint": fingerprint, "inventory": inventory(requests),
                "estimate": stats, "samples": entries}
    atomic_write(args.samples / "review.json", json_bytes(manifest))
    controls = "".join(
        f'<section><h2>{html.escape(row["sample"].replace("-", " ").title())}</h2>'
        f'<p>{row["chapter"]} · {html.escape(row["voice"])}</p>'
        f'<audio controls preload="none" src="{row["sample"]}.mp3"></audio>'
        f'<details><summary>Reference text</summary><p>{html.escape(row["text"])}</p></details></section>' for row in entries
    )
    atomic_write(args.samples / "index.html", (
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" '
        'content="width=device-width"><title>English Connection audio review</title>'
        '<style>body{color-scheme:light dark;font:1rem system-ui;max-width:52rem;margin:3rem auto;padding:0 1rem}'
        'main{display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:1rem}'
        'section{border:1px solid GrayText;border-radius:12px;padding:1rem}h2{font-size:1rem}'
        'audio{width:100%}details p{white-space:pre-wrap}</style><h1>English Connection audio review</h1><main>' + controls + '</main></html>'
    ).encode())
    print(json.dumps(manifest["estimate"]), flush=True)


def require_approval(args, approval, fingerprint):
    if not args.approve_samples or args.approve_samples != approval:
        raise ValueError("Supply the approved sample ID from the review manifest before generation or publication.")
    manifest = json.loads((args.samples / "review.json").read_bytes())
    if manifest["approval"] != approval or manifest["fingerprint"] != fingerprint or not manifest["samples"]:
        raise ValueError("Sample review does not match this generation plan.")
    for sample in manifest["samples"]:
        if digest_file(args.samples / (sample["sample"] + ".mp3")) != sample["sha256"]:
            raise ValueError(f"Review sample changed: {sample['sample']}")
    return manifest


def batch(args, groups, manifest):
    validator = mp3_validator()
    progress = BatchProgress(args.cache, len(groups), manifest["approval"], manifest["estimate"]["render_hours"])
    completed = set()
    try:
        (args.cache / "batch-errors.jsonl").touch(exist_ok=True)
        progress.update("checking cache", force=True)
        cache_keys = {path.stem for path in (args.cache / ASSET_NAMESPACE).glob("*.json")}
        for key in groups.keys() & cache_keys:
            if read_cache(args.cache, key, validator):
                completed.add(key)
                progress.reused += 1
            else:
                progress.event("invalid_cache", key, groups[key], "Checksum or MP3 validation failed")
            progress.checked += 1
            progress.update("checking cache")

        reused = completed.copy()
        pending = [key for key in groups if key not in completed]
        if pending:
            progress.render_start = time.monotonic()
            progress.update("rendering", force=True)
            renderer = KokoroRenderer(args.model, args.voices, args.threads)
            for key in pending:
                rows = groups[key]

                def log_retry(attempt, error):
                    progress.event("retry", key, rows, error, attempt)
                    progress.update("rendering", force=True)

                try:
                    generate(args.cache, key, rows[0].clip, renderer, validator=validator,
                             on_retry=log_retry, use_cache=False)
                except (OSError, ValueError, RuntimeError) as error:
                    progress.failures[key] = progress.event("failed", key, rows, error)
                else:
                    completed.add(key)
                    progress.generated += 1
                progress.update("rendering")

        progress.render_end = progress.verify_start = time.monotonic()
        progress.update("verifying", force=True)
        for key in groups:
            if key not in completed:
                continue
            item = read_cache(args.cache, key, validator)
            if item is None:
                reason = "Final checksum or MP3 validation failed"
                progress.failures[key] = progress.event("validation_failed", key, groups[key], reason)
                if key in reused:
                    progress.reused -= 1
                else:
                    progress.generated -= 1
            else:
                progress.verified += 1
                progress.audio_seconds += item["seconds"]
                progress.total_bytes += item["bytes"]
            progress.update("verifying")
    except KeyboardInterrupt:
        progress.finish("interrupted")
        raise SystemExit(130) from None
    except Exception as error:
        progress.event("batch_error", None, [], error)
        progress.finish("error")
        raise
    progress.finish("complete" if not progress.failures else "incomplete")
    return not progress.failures


def args_for_cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("inventory", "samples", "batch", "publish"))
    parser.add_argument("--source", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--cache", type=Path, default=Path("local/audio-cache"))
    parser.add_argument("--samples", type=Path, default=Path("local/audio-samples"))
    parser.add_argument("--model", type=Path, default=Path("local/audio-model/kokoro-v1.0.int8.onnx"))
    parser.add_argument("--voices", type=Path, default=Path("local/audio-model/voices-v1.0.bin"))
    parser.add_argument("--threads", type=int, choices=range(1, 17), default=4)
    parser.add_argument("--approve-samples")
    parser.add_argument("--preflight", action="store_true", help="Check the publication target and local cache without writing")
    parser.add_argument("--upload-workers", type=int, choices=range(1, 17), default=16)
    parser.add_argument("--target", choices=("local", "supabase"))
    return parser


def main():
    parser = args_for_cli()
    args = parser.parse_args()
    if args.preflight and args.action != "publish":
        parser.error("--preflight applies to publish")
    requests = plan(args.source, ADAPTER_VERSION)
    print(json.dumps(inventory(requests)), flush=True)
    if args.action == "inventory":
        return
    fingerprint = model_fingerprint(args.model, args.voices)
    groups = grouped(requests, fingerprint)
    approval = digest_bytes(json_bytes([fingerprint, sorted(
        (r.chapter, r.revision, r.id, r.text_hash, key) for key, rows in groups.items() for r in rows
    )]))
    if args.action in {"batch", "publish"}:
        manifest = require_approval(args, approval, fingerprint)
    args.cache.mkdir(parents=True, exist_ok=True)
    lock = sqlite3.connect(args.cache / "worker.sqlite", timeout=0)
    try:
        lock.execute("BEGIN EXCLUSIVE")
        if args.action == "samples":
            samples(args, requests, groups, fingerprint, approval)
        elif args.action == "batch":
            if not batch(args, groups, manifest):
                raise SystemExit(1)
        else:
            from scripts.publish_audio import publish

            if not args.target:
                parser.error("publish requires --target")
            publish(args, groups, f"{RECIPE}:{fingerprint}")
    finally:
        lock.close()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as exc:
        sys.exit(str(exc))
