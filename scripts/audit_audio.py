"""Decode every planned clip and verify its source recipe, cache and sentence cues."""

import argparse
import json
from collections import Counter
from pathlib import Path
from time import perf_counter

from backend.content import ADAPTER_VERSION
from scripts.audio_generation import asset_path, grouped, read_cache
from scripts.audio_recipes import SAMPLE_RATE, model_fingerprint, plan


def audit(chapters, cache, models, output):
    import miniaudio
    import numpy as np

    started = perf_counter()
    fingerprint = model_fingerprint(models / "kokoro-v1.0.int8.onnx", models / "voices-v1.0.bin")
    groups = grouped(plan(chapters, ADAPTER_VERSION), fingerprint)
    summary = Counter(mappings=sum(map(len, groups.values())), clips=len(groups))
    output.mkdir(parents=True, exist_ok=True)
    with (output / "assets.jsonl").open("w", encoding="utf-8") as ledger:
        for key, requests in sorted(groups.items()):
            clip = requests[0].clip
            issues = []
            review = []
            metadata = read_cache(cache, key)
            if not metadata:
                issues.append("missing or checksum mismatch")
            duration = None
            try:
                path = asset_path(cache, key, "mp3")
                info = miniaudio.mp3_get_file_info(str(path))
                samples = miniaudio.decode_file(str(path), nchannels=1, sample_rate=SAMPLE_RATE).samples
                duration = len(samples) / SAMPLE_RATE
                if info.sample_rate != SAMPLE_RATE or info.nchannels != 1:
                    issues.append("unexpected encoding")
                data = np.asarray(samples, dtype=np.float32) / 32768
                peak = float(np.max(np.abs(data))) if len(data) else 0.0
                rms = float(np.sqrt(np.mean(data ** 2))) if len(data) else 0.0
                if duration < .16 or peak < .01 or rms < .001:
                    issues.append("empty, too short or silent")
                if metadata and abs(duration - metadata["seconds"]) > .12:
                    issues.append("duration differs from render manifest")
                if rms and rms < .008:
                    review.append("low signal level")
                if duration and np.count_nonzero(np.abs(data) >= .999) / len(data) > .01:
                    review.append("possible clipping")
                if duration > 1.5 and np.max(np.abs(data[-SAMPLE_RATE:])) < .005:
                    review.append("long final silence")
            except (OSError, miniaudio.DecodeError) as error:
                issues.append(type(error).__name__)
            if clip.cues:
                summary["cue_files"] += 1
                cues = metadata["cues"] if metadata else []
                if [cue["text"] for cue in cues] != list(clip.parts):
                    issues.append("sentence text differs from render recipe")
                end = 0
                for cue in cues:
                    if not end <= cue["start"] < cue["end"] <= (duration or 0) + .03:
                        issues.append("invalid sentence timing")
                        break
                    end = cue["end"]
            elif metadata and metadata["cues"]:
                issues.append("unexpected cues")
            summary["failed" if issues else "passed"] += 1
            if review:
                summary["needs_listening_review"] += 1
            ledger.write(json.dumps({
                "key": key, "seconds": duration, "sha256": metadata.get("sha256") if metadata else None,
                "voice": clip.voice, "cues": clip.cues,
                "references": [[request.chapter, request.id] for request in requests],
                "issues": issues, "review": review,
            }) + "\n")
    report = {**summary, "renderer_fingerprint": fingerprint, "seconds_elapsed": round(perf_counter() - started, 2)}
    (output / "summary.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))
    return int(summary["failed"] > 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chapters", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--cache", type=Path, default=Path("local/audio-cache"))
    parser.add_argument("--models", type=Path, default=Path("local/audio-model"))
    parser.add_argument("--output", type=Path, default=Path("local/final-audit/audio"))
    args = parser.parse_args()
    raise SystemExit(audit(args.chapters, args.cache, args.models, args.output))


if __name__ == "__main__":
    main()
