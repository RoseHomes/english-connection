"""Versioned item bank and deterministic scoring for curriculum placement."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from random import SystemRandom

DATA = Path(__file__).resolve().parent / "data"
SKILLS = ("vocabulary", "grammar", "reading", "listening")
LEVELS = ("A1", "A2", "B1", "B2")
ENTRY = ("ec-v01-u01", "ec-v03-u01", "ec-v04-u01", "ec-v06-u01")
PREFIXES = ("a1", "a1a2", "a2", "b1", "work", "b2")
BLOCK_SIZE = 2
ROUNDS = 5
TOTAL = len(SKILLS) * BLOCK_SIZE * ROUNDS
BANK_VERSION = 1
random = SystemRandom()


@dataclass(frozen=True)
class Question:
    id: str
    skill: str
    level: int
    chapter: str
    lesson: str
    stimulus: str
    prompt: str
    choices: tuple[str, ...]


def load_bank(path):
    bank = {}
    group_counts = Counter()
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        if line.startswith("["):
            label, skill = line.strip("[]").split()
            level = LEVELS.index(label)
            continue
        ref, stimulus, prompt, *choices = (part.strip() for part in line.split("|"))
        volume, unit, lesson = ref.split("-")
        group_counts[label, skill] += 1
        item_id = f"{label.lower()}-{skill}-{group_counts[label, skill]:02}"
        if (skill not in SKILLS or len(choices) != 4 or not all(choices) or not prompt
                or len({choice.casefold() for choice in choices}) != 4
                or bool(stimulus) != (skill in ("reading", "listening"))):
            raise ValueError(f"Invalid placement question {item_id}")
        chapter_id = f"ec-v{volume}-u{unit}"
        lesson_id = f"{PREFIXES[int(volume) - 1]}-u{unit}-l{lesson}"
        bank[item_id] = Question(item_id, skill, level, chapter_id, lesson_id, stimulus, prompt, tuple(choices))
    for level, label in enumerate(LEVELS):
        for skill in SKILLS:
            if group_counts[label, skill] < (ROUNDS - level) * BLOCK_SIZE:
                raise ValueError(f"Too few items to complete {label} {skill} without repeats")
    return bank


BANKS = {1: load_bank(DATA / "placement-v1.txt")}


def correct(item):
    selection = item["response"]
    return selection is not None and item["order"][selection] == 0


def next_item(items, bank, avoid_first=None):
    skill = SKILLS[len(items) % len(SKILLS)]
    previous = [item for item in items if bank[item["id"]].skill == skill]
    level = 0
    if previous:
        level = bank[previous[-1]["id"]].level
        if len(previous) % BLOCK_SIZE == 0:
            successes = sum(correct(item) for item in previous[-BLOCK_SIZE:])
            if successes == BLOCK_SIZE:
                level = min(level + 1, len(LEVELS) - 1)
            elif not successes:
                level = max(level - 1, 0)
    used = {item["id"] for item in previous}
    if not items and avoid_first:
        used.add(avoid_first)
    candidates = [question.id for question in bank.values()
                  if question.skill == skill and question.level == level and question.id not in used]
    return {"id": random.choice(candidates), "order": random.sample(range(4), 4)}


def estimate(items, bank):
    scores = {}
    review = {}
    for skill in SKILLS:
        evidence = defaultdict(list)
        for item in items:
            question = bank[item["id"]]
            if question.skill == skill:
                evidence[question.level].append(item)
        band = -1
        for level in range(len(LEVELS)):
            tested = evidence[level]
            hits = sum(correct(item) for item in tested)
            if hits < 2 or hits * 4 < len(tested) * 3:
                break
            band = level
        tested = [item for group in evidence.values() for item in group]
        scores[skill] = {
            "band": band, "correct": sum(correct(item) for item in tested),
            "answered": sum(item["response"] is not None for item in tested), "total": len(tested),
        }
        review[skill] = evidence

    bands = sorted(score["band"] for score in scores.values())
    answered = sum(score["answered"] for score in scores.values())
    sufficient = answered >= 24 and all(score["answered"] >= 4 for score in scores.values())
    band = max(0, min(bands[1], bands[0] + 1))
    chapter = ENTRY[band if sufficient else 0]
    prerequisites = []
    for skill, score in scores.items():
        if not sufficient or score["band"] >= band:
            continue
        # Use missed or skipped objectives at the first unconfirmed tier.
        for item in review[skill][score["band"] + 1]:
            question = bank[item["id"]]
            if not correct(item):
                prerequisites.append({"skill": skill, "chapter": question.chapter, "lesson": question.lesson})
                break
    # A learner with comparable skill bands may still benefit from a bridge lesson.
    if sufficient and not prerequisites and band:
        bridge = {
            1: ("grammar", "ec-v02-u14", "a1a2-u14-l01"),
            2: ("reading", "ec-v03-u21", "a2-u21-l11"),
            3: ("listening", "ec-v04-u21", "b1-u21-l03"),
        }[band]
        prerequisites.append(dict(zip(("skill", "chapter", "lesson"), bridge, strict=True)))
    return {
        "level": LEVELS[band] if sufficient else None, "foundation": sufficient and bands[1] < 0,
        "correct": sum(score["correct"] for score in scores.values()), "answered": answered, "total": len(items),
        "skills": scores, "chapter": chapter, "prerequisites": prerequisites,
    }
