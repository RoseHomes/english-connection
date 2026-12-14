"""Read-only structural inventory of local curriculum sources."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

from scripts.audit_checks import COLLECTIONS, check_corpus


def read_sources(root):
    for path in sorted(root.rglob("*.json")):
        raw = path.read_bytes()
        try:
            data = json.loads(raw, object_pairs_hook=unique_keys, parse_constant=invalid_constant)
        except (ValueError, UnicodeError) as error:
            yield path.relative_to(root).as_posix(), hashlib.sha256(raw).hexdigest(), None, str(error)
        else:
            yield path.relative_to(root).as_posix(), hashlib.sha256(raw).hexdigest(), data, None


def invalid_constant(token):
    raise ValueError(f"Invalid JSON constant: {token}")


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def inventory(root):
    shapes = defaultdict(Counter)
    values = defaultdict(Counter)
    files, chapters, issues = [], [], []
    required = COLLECTIONS | {"id", "sequence", "schema_version", "level_target",
                              "title_en", "title_th", "prerequisites", "reading", "checkpoint"}
    for path, digest, data, error in read_sources(root):
        entry = {"file": path, "sha256": digest, "error": error,
                 "root": list(data) if isinstance(data, dict) else type(data).__name__}
        files.append(entry)
        if error:
            issues.append(("invalid_json", path, error))
            continue
        scan(data, "", shapes, values)
        if not isinstance(data, dict):
            issues.append(("invalid_root", path))
            continue
        missing = sorted(required - data.keys())
        if missing:
            issues.append(("missing_fields", path, missing))
            continue
        entry.update({key: data[key] for key in ("id", "sequence", "schema_version", "level_target")})
        chapters.append(data)
    if not issues:
        try:
            issues.extend(check_corpus(chapters))
        except (TypeError, KeyError, AttributeError) as error:
            issues.append(("invalid_reference_structure", type(error).__name__))
    return {"files": files, "shapes": shapes, "values": values, "issues": issues}


def scan(value, path, shapes, values):
    if isinstance(value, dict):
        shapes[path][" ".join(sorted(value))] += 1
        for key, child in value.items():
            scan(child, f"{path}.{key}", shapes, values)
    elif isinstance(value, list):
        values[path]["[] empty" if not value else "[] populated"] += 1
        for child in value:
            scan(child, f"{path}[]", shapes, values)
    elif path.rsplit(".", 1)[-1].lower() in {
        "type", "item_type", "exercise_type", "chapter_id", "chapter_number",
        "schema_version", "level", "level_target", "volume", "status", "kind", "format",
        "availability", "grading", "mode", "language_review",
    } or "prerequisite" in path.lower():
        values[path][str(value)] += 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(inventory(args.root), ensure_ascii=False, indent=2), encoding="utf-8")

