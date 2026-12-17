"""Offline rendering recipes. The web application never imports the TTS stack."""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from dataclasses import asdict, dataclass
from importlib.metadata import version
from pathlib import Path
from time import perf_counter

RECIPE = "kokoro-us-v1"
BITRATE = 48
SAMPLE_RATE = 24000
VOICES = ("af_heart", "am_michael", "af_bella")
MODES = set("""
    natural word sentence dialogue dialogue_turn reading spelling spell_letters
    letter_name minimal_pair code number time
""".split())
DEPENDENCIES = ("kokoro-onnx", "onnxruntime", "numpy", "espeakng-loader", "phonemizer", "lameenc")
LETTER = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (
    "eɪ", "bi", "si", "di", "i", "ɛf", "dʒi", "eɪtʃ", "aɪ", "dʒeɪ", "keɪ", "ɛl", "ɛm",
    "ɛn", "oʊ", "pi", "kju", "ɑɹ", "ɛs", "ti", "ju", "vi", "dəbəlju", "ɛks", "waɪ", "zi",
), strict=True))
# Source vocabulary senses distinguish these American English heteronyms.
HETERONYMS = {
    ("address", "noun"): "ˈædɹɛs", ("address", "verb"): "ədɹˈɛs",
    ("close", "adjective"): "kloʊs", ("close", "verb"): "kloʊz",
    ("increase", "noun"): "ˈɪnkɹis", ("increase", "verb"): "ɪnkɹˈis",
    ("record", "noun"): "ɹˈɛkɚd", ("record", "verb"): "ɹɪkˈɔɹd",
    ("read", "verb"): "ɹid",
}


def digest_bytes(content):
    return hashlib.sha256(content).hexdigest()


def digest_file(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def atomic_write(path, data):
    import os
    import tempfile

    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        with temp.open("wb") as file:
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


@dataclass(frozen=True)
class Clip:
    voice: str
    parts: tuple[str, ...]
    phonemes: bool = False
    cues: bool = False

    def key(self, fingerprint):
        return digest_bytes(json_bytes([fingerprint, asdict(self)]))


@dataclass(frozen=True)
class Request:
    chapter: str
    revision: str
    id: str
    text_hash: str
    mode: str
    clip: Clip
    text: str = ""


def sentences(text):
    # The current corpus uses conventional punctuation and occasional titles,
    # decimals, and web/email text. A sentence boundary requires following space.
    boundaries = re.finditer(
        r"(?<!\bMr\.)(?<!\bMs\.)(?<!\bDr\.)(?<!\bSt\.)(?<!\b[A-Z]\.)(?<=[.!?])\s+(?=[A-Z\d'\"])",
        text,
    )
    parts = []
    start = 0
    for boundary in boundaries:
        if text[boundary.start() - 4:boundary.start()] in {"a.m.", "p.m."} and text.startswith(
            "Bangkok time", boundary.end()
        ):
            continue
        parts.append(text[start:boundary.start()])
        start = boundary.end()
    return (*parts, text[start:]) if text else ()


def spoken_spelling(text, mode):
    if mode == "spelling":
        groups = re.split(r"\s{2,}", text.upper())
        return ",, ".join(", ".join(LETTER[c] if c != "-" else "hˈaɪfən" for c in group if c != " ")
                          for group in groups)
    return ",, ".join(", ".join(LETTER[c] for c in word) for word in text.upper().split())


def plan(root, adapter_version):
    result = []
    for path in sorted(root.rglob("*.json")):
        contents = path.read_bytes()
        data = json.loads(contents)
        revision = digest_bytes(f"{adapter_version}:{digest_bytes(contents)}".encode())
        readings = {item["audio_id"] for item in data["readings"]}
        senses = {item["audio_id"]: item["pos"] for item in data["vocabulary"]}
        voices = {}
        for dialogue in data["dialogues"]:
            speakers = list(dict.fromkeys(turn["speaker"] for turn in dialogue["turns"]))
            for turn in dialogue["turns"]:
                if len(speakers) > len(VOICES):
                    raise ValueError(f"Too many speakers in {dialogue['id']}")
                voice = VOICES[speakers.index(turn["speaker"])]
                prior = voices.setdefault(turn["audio_id"], voice)
                if prior != voice:
                    raise ValueError(f"Conflicting speaker assignments for {turn['audio_id']}")
        for item in data["audio_requests"]:
            mode = item["mode"]
            if mode not in MODES:
                raise ValueError(f"Unknown audio mode {mode!r} at {item['id']}")
            if item["status"] != "pending_generation":
                continue
            source = item["text_en"]
            # Preserve spelling-group boundaries while normalizing other requests.
            clean = " ".join(unicodedata.normalize("NFC", source).split())
            voice = voices.get(item["id"], VOICES[0])
            passage = mode == "reading" or item["id"] in readings
            variant = HETERONYMS.get((clean.lower(), senses.get(item["id"])))
            if mode in {"spelling", "spell_letters", "letter_name"}:
                clip = Clip(voice, (spoken_spelling(source.strip(), mode),), True)
            elif variant:
                clip = Clip(voice, (variant,), True)
            else:
                clip = Clip(voice, sentences(clean) if passage else (clean,), cues=passage)
            result.append(Request(data["id"], revision, item["id"], digest_bytes(source.encode()), mode, clip, source))
    if not result:
        raise ValueError("No pending source audio requests found")
    return result


def model_fingerprint(model, voices):
    runtime = {package: version(package) for package in DEPENDENCIES}
    return digest_bytes(json_bytes([RECIPE, digest_file(Path(__file__)), digest_file(model),
                                   digest_file(voices), runtime]))


def pronunciation_text(text):
    text = re.sub(r"\bA(?= is a vowel letter\b)", "A,", text)
    # The source has specific completed actions where 'read' sounds like 'red'.
    text = re.sub(r"\b((?:have you|i've|sara has|stayed home and) )read\b", r"\1red", text, flags=re.I)
    text = re.sub(r"\b(she )read(?= (?:a book and cooked dinner|the letter yesterday)\b)", r"\1red", text, flags=re.I)
    return re.sub(r"(?<![\w-])(?:[A-Z]-){2,}[A-Z](?![\w-])",
                  lambda match: ", ".join(match[0].split("-")), text)


class KokoroRenderer:
    def __init__(self, model, voices, threads):
        import onnxruntime as ort
        from kokoro_onnx import Kokoro

        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
        self.model = Kokoro.from_session(session, str(voices))

    def render(self, clip):
        import lameenc
        import numpy as np

        started = perf_counter()
        encoder = lameenc.Encoder()
        encoder.set_in_sample_rate(SAMPLE_RATE)
        encoder.set_out_sample_rate(SAMPLE_RATE)
        encoder.set_channels(1)
        encoder.set_bit_rate(BITRATE)
        encoder.set_quality(2)
        audio = bytearray()
        cues = []
        offset = 0
        for index, part in enumerate(clip.parts):
            samples, sample_rate = self.model.create(
                part if clip.phonemes else pronunciation_text(part), voice=clip.voice,
                lang="en-us", is_phonemes=clip.phonemes,
            )
            if sample_rate != SAMPLE_RATE or not len(samples) or not np.isfinite(samples).all():
                raise ValueError("Invalid waveform returned by model")
            if not np.any(np.abs(samples) > 0.001):
                raise ValueError("Model produced silence")
            # Short margins preserve consonant onsets/offsets and absorb MP3 encoder padding.
            pcm = np.pad(np.clip(samples, -1, 1), (1920, 4800 if clip.cues else 2880))
            start = offset
            offset += len(pcm)
            audio.extend(encoder.encode((pcm * 32767).astype("<i2").tobytes()))
            if clip.cues:
                cues.append({"text": part, "start": round(start / SAMPLE_RATE, 3),
                             "end": round(offset / SAMPLE_RATE, 3)})
        audio.extend(encoder.flush())
        return bytes(audio), {"seconds": offset / SAMPLE_RATE, "generation_seconds": perf_counter() - started,
                              "cues": cues}


def sample_selection(requests):
    groups = {}
    for mode in ("word", "sentence", "letter_name", "spelling", "code", "minimal_pair", "number", "time"):
        candidates = [request for request in requests if request.mode == mode]
        if candidates:
            if mode == "minimal_pair":
                groups["minimal-pair-ship"] = next((r for r in candidates if r.clip.parts == ("ship",)), candidates[0])
                groups["minimal-pair-sheep"] = next((r for r in candidates if r.clip.parts == ("sheep",)), candidates[-1])
            elif mode == "spelling":
                groups[mode] = max(candidates, key=lambda r: ",, " in r.clip.parts[0])
            elif mode == "word":
                for name, part in (("vocabulary", "surname"), ("noun-record", "ɹˈɛkɚd"),
                                   ("verb-record", "ɹɪkˈɔɹd")):
                    groups[name] = next((r for r in candidates if r.clip.parts == (part,)), candidates[0])
            else:
                groups[mode.replace("_", "-")] = candidates[0]
    past = next((r for r in requests if r.text == "She read the letter yesterday."), None)
    if past:
        groups["past-tense-sentence"] = past
    dialogue = [request for request in requests if request.mode == "dialogue"]
    if dialogue:
        first = dialogue[0]
        match = first.id.rsplit("-", 1)[0] + "-"
        for index, request in enumerate((r for r in dialogue if r.chapter == first.chapter and
                                        r.id.startswith(match)), 1):
            groups[f"dialogue-{index:02}"] = request
    readings = [r for r in requests if r.mode == "reading"]
    early = next((r for r in requests if r.clip.cues and r.mode == "natural"), None)
    if early:
        groups["passage-with-spelling"] = early
    if readings:
        groups["long-passage"] = max(readings, key=lambda r: sum(map(len, r.clip.parts)))
    return groups


def inventory(requests):
    return {
        "requests": len(requests),
        "modes": dict(Counter(request.mode for request in requests)),
        "unique_assets": len({request.clip for request in requests}),
        "source_chapters": len({request.chapter for request in requests}),
    }
