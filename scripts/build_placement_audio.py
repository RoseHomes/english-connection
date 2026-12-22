"""Bundle placement v1 listening clips with the existing offline audio pipeline."""

import argparse
from pathlib import Path

from backend.content import ADAPTER_VERSION
from backend.placement import BANKS, DATA
from scripts.audio_generation import asset_path, read_cache
from scripts.audio_recipes import (
    VOICES,
    Clip,
    KokoroRenderer,
    atomic_write,
    model_fingerprint,
    plan,
    sentences,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chapters", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--cache", type=Path, default=Path("local/audio-cache"))
    parser.add_argument("--models", type=Path, default=Path("local/audio-model"))
    args = parser.parse_args()
    model = args.models / "kokoro-v1.0.int8.onnx"
    voices = args.models / "voices-v1.0.bin"
    fingerprint = model_fingerprint(model, voices)
    sources = {(request.chapter, request.id): request for request in plan(args.chapters, ADAPTER_VERSION)}
    renderer = KokoroRenderer(model, voices, threads=3)
    output = DATA / "placement-audio" / "1"
    questions = [question for question in BANKS[1].values() if question.skill == "listening"]
    for index, question in enumerate(questions):
        if question.stimulus.startswith("@"):
            source = sources[question.chapter, question.stimulus[1:]]
            key = source.clip.key(fingerprint)
            if not read_cache(args.cache, key):
                raise RuntimeError(f"Approved curriculum cache clip is unavailable: {source.id}")
            audio = asset_path(args.cache, key, "mp3").read_bytes()
        else:
            audio, _ = renderer.render(Clip(VOICES[index % len(VOICES)], sentences(question.stimulus)))
        atomic_write(output / f"{question.id}.mp3", audio)
    print(f"Bundled {len(questions)} placement clips")


if __name__ == "__main__":
    main()
