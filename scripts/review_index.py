"""Export only versioned review-set navigation for runtime roles without review_set SELECT."""
import argparse
import json
from hashlib import sha256
from pathlib import Path

from backend.content import ADAPTER_VERSION
from scripts.inventory import read_sources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--output", type=Path, default=Path("backend/data/review-index.json"))
    args = parser.parse_args()
    index = {}
    for path, digest, data, error in read_sources(args.root):
        if error:
            raise ValueError(f"Unable to read {path}")
        if data["id"] in index:
            raise ValueError(f"Duplicate chapter in {path}")
        index[data["id"]] = {
            "version": sha256(f"{ADAPTER_VERSION}:{digest}".encode()).hexdigest(),
            "items": [{"id": f"day:{row['day']}", "day": row["day"], "note_th": row["note_th"],
                       "exercise_ids": row["exercise_ids"]} for row in data["review_sets"]],
        }
    if not index:
        raise ValueError("No chapters found")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.replace(args.output)
    print(f"Indexed review navigation for {len(index)} chapters")


if __name__ == "__main__":
    main()
