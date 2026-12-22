"""Write a private, per-record curriculum screening ledger without changing sources."""

import argparse
import json
import re
import unicodedata
from collections import Counter
from hashlib import sha256
from pathlib import Path

from backend.content import lesson_steps
from scripts.audit_checks import COLLECTIONS, check_corpus
from scripts.import_content import validate

LEARNING_RECORDS = COLLECTIONS - {"audio_requests"}
SPELLING = re.compile(
    r"\b(?:recieve|seperate|definately|occured|untill|sucessful|langauge|pronounciation|wierd|"
    r"begining|enviroment|accomodation|neccessary|grammer)\b", re.I,
)
USAGE = re.compile(
    r"\b(?:discuss about|depends of|despite of|informations|equipments|advices|furnitures|"
    r"more better|return back|refered|can to)\b", re.I,
)
SOURCE_AUDIO_ANSWER = {
    "code_dictation", "listen_choice", "listen_spelling", "listening_letter", "sentence_dictation", "spelling_dictation",
}
DIGITS = dict(zip("zero one two three four five six seven eight nine".split(), "0123456789", strict=True))


def key(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def word_tokens(text):
    return Counter(re.findall(r"[\w'’]+", key(text)))


def code_dictation(transcript):
    parts = []
    for fragment in transcript.split(","):
        word = fragment.strip().casefold()
        match = re.fullmatch(r"(capital|lowercase) ([a-z])", word)
        if match:
            case, letter = match.groups()
            parts.append(letter.upper() if case == "capital" else letter)
        elif word in DIGITS:
            parts.append(DIGITS[word])
        else:
            return None
    return "".join(parts)


def strings(value, path=""):
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, dict):
        for name, child in value.items():
            yield from strings(child, f"{path}/{name}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from strings(child, f"{path}/{index}")


def findings(kind, record, lesson, audio, passages, concepts, repeats):
    issues = set()
    for field, value in strings(record):
        if any(character in value for character in ("\ufffd", "\ufeff", "\x00")):
            issues.add(("invisible_or_replacement_character", field))
        if value != value.strip() and field.split("/")[-1] not in {"ipa_us", "ipa_uk"}:
            issues.add(("outer_whitespace", field))
        if SPELLING.search(value) and not field.startswith("/options/"):
            issues.add(("spelling_candidate", field))
        if USAGE.search(value) and (not field.startswith("/options/") or value == record.get("answer")):
            issues.add(("usage_candidate", field))
    if kind == "lessons":
        relevant = [step["type"] for step in lesson_steps(lesson) if step["type"] in {"explanation", "exercise"}]
        if relevant and relevant[0] == "exercise":
            issues.add(("practice_before_explanation", "/steps"))
    if kind == "exercises":
        prompt, answer, typ = (record[name] for name in ("prompt", "answer", "type"))
        options = record.get("options")
        if options and (answer not in options or len(set(options)) < len(options)):
            issues.add(("invalid_choices", "/options"))
        if repeats[(record["lesson_id"], typ, prompt, answer)] > 1:
            issues.add(("identical_item_in_lesson", "/prompt"))
        if typ == "word_order":
            if word_tokens(prompt.partition(":")[2]) != word_tokens(answer):
                issues.add(("word_bank_does_not_match_answer", "/answer"))
        if typ in SOURCE_AUDIO_ANSWER and record.get("audio_id"):
            reference = audio[record["audio_id"]]["text_en"]
            if typ == "code_dictation":
                same = code_dictation(reference) == answer
            elif typ == "spelling_dictation":
                same = re.sub(r"[^a-z0-9]", "", key(answer)) == re.sub(r"[^a-z0-9]", "", key(reference))
            else:
                same = key(answer) == key(reference)
            if not same:
                issues.add(("audio_answer_mismatch", "/answer"))
        if typ in {"reading", "reading_comprehension", "listening_comprehension"}:
            passage = passages.get(record.get("resource_id")) or passages.get(record.get("audio_id"))
            if passage is None and typ == "reading_comprehension":
                match = re.match(r"^บทอ่าน (\d+):", prompt)
                passage = passages.get(int(match[1])) if match else None
            if passage:
                question = prompt.partition(":")[2].strip() if typ.endswith("_comprehension") else prompt
                if not any(q["en"] == question and q["answer"] == answer for q in passage["questions"]):
                    issues.add(("comprehension_key_mismatch", "/answer"))
            elif typ != "reading":
                issues.add(("unresolved_passage_link", "/prompt"))
    for aid, phrase, field in concepts:
        if aid and audio[aid]["text_en"] != phrase:
            issues.add(("linked_audio_text_differs", field))
    return sorted(issues)


def audio_links(kind, item):
    if kind == "dialogues":
        return [(turn["audio_id"], turn["en"], f"/turns/{index}/en") for index, turn in enumerate(item["turns"])]
    if kind == "vocabulary":
        return [(item["audio_id"], item["en"], "/en"),
                (item["example_audio_id"], item["example_en"], "/example_en")]
    if kind in {"examples", "readings"}:
        return [(item["audio_id"], item["en"], "/en")]
    return []


def audit(root, output):
    sources, validation = validate(root)
    if validation["errors"]:
        raise ValueError("Resolve structural errors before running the editorial ledger")
    output.mkdir(parents=True, exist_ok=True)
    totals = Counter()
    flags = Counter()
    exercise_types = Counter()
    volumes = {}
    candidates = []
    source_index = []
    for volume in range(1, 7):
        counts = Counter()
        temporary = output / f"volume-{volume:02}.tmp"
        with temporary.open("w", encoding="utf-8") as ledger:
            for source in sorted(sources, key=lambda item: item.chapter.sequence):
                chapter = source.raw
                if int(chapter["id"][4:6]) != volume:
                    continue
                source_index.append({"chapter": chapter["id"], "file": source.path, "sha256": source.digest})
                lessons = dict(zip((item["id"] for item in chapter["lessons"]), source.chapter.lessons, strict=True))
                audio = {item["id"]: item for item in chapter["audio_requests"]}
                passages = {identity: row for index, row in enumerate(chapter["readings"], 1)
                            for identity in (row["id"], row["audio_id"], index)}
                repeats = Counter((item["lesson_id"], item["type"], item["prompt"], item["answer"])
                                  for item in chapter["exercises"])
                collections = {kind: chapter[kind] for kind in sorted(COLLECTIONS)}
                collections["chapters"] = [{name: value for name, value in chapter.items() if name not in COLLECTIONS}]
                for kind, items in collections.items():
                    for index, item in enumerate(items):
                        item_id = item.get("id", f"day:{item.get('day', index + 1)}")
                        if kind == "exercises":
                            exercise_types[item["type"]] += 1
                        counts[kind] += 1
                        issues = findings(kind, item, lessons.get(item_id), audio, passages,
                                          audio_links(kind, item), repeats)
                        for issue, _field in issues:
                            flags[issue] += 1
                        entry = {
                            "chapter": chapter["id"], "collection": kind, "id": item_id,
                            "sha256": sha256(json.dumps(item, sort_keys=True, ensure_ascii=False).encode()).hexdigest(),
                            "text_fields_screened": sum(1 for _ in strings(item)),
                            "language_review": "pending_contextual_review" if kind in LEARNING_RECORDS else None,
                            "candidates": issues,
                        }
                        ledger.write(json.dumps(entry, ensure_ascii=False) + "\n")
                        if issues:
                            candidates.append(entry)
        temporary.replace(output / f"volume-{volume:02}.jsonl")
        volumes[volume] = dict(counts)
        totals.update(counts)
    summary = {
        "totals": totals, "volumes": volumes, "exercise_types": exercise_types,
        "candidates_by_check": flags, "records_with_candidates": len(candidates),
        "structural_notices": Counter(issue[0] for issue in check_corpus([source.raw for source in sources])),
        "source_files": source_index,
    }
    (output / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    with (output / "unresolved.jsonl").open("w", encoding="utf-8") as file:
        for item in candidates:
            file.write(json.dumps(item, ensure_ascii=False) + "\n")
    print(json.dumps({name: summary[name] for name in ("totals", "candidates_by_check", "records_with_candidates")}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("docs/chapter"))
    parser.add_argument("--output", type=Path, default=Path("local/final-audit/editorial"))
    args = parser.parse_args()
    audit(args.root, args.output)


if __name__ == "__main__":
    main()
