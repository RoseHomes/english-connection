"""Local MP3 validation and persistent batch progress."""
import json
import sys
from datetime import datetime, timezone
from time import monotonic

from scripts.audio_recipes import SAMPLE_RATE, atomic_write, json_bytes


def mp3_validator():
    try:
        from miniaudio import DecodeError, mp3_read_s16
    except ImportError as exc:
        raise RuntimeError("Install miniaudio==1.73 in the offline audio environment to validate MP3s.") from exc

    def validate(payload, metadata):
        try:
            audio = mp3_read_s16(payload)
        except (DecodeError, ValueError) as exc:
            raise ValueError("The MP3 did not decode") from exc
        if audio.sample_rate != SAMPLE_RATE or audio.nchannels != 1:
            raise ValueError("Expected a 24 kHz mono MP3")
        if not metadata["seconds"] <= audio.duration <= metadata["seconds"] + 0.12:
            raise ValueError("Decoded duration does not match the rendered waveform")
        if not audio.samples or max(max(audio.samples), -min(audio.samples)) < 24:
            raise ValueError("The decoded MP3 is silent")

    return validate


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def clock(seconds):
    if seconds is None:
        return "--:--:--"
    minutes, seconds = divmod(max(0, round(seconds)), 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02}"


class BatchProgress:
    def __init__(self, root, total, approval, estimated_hours):
        self.root = root
        self.total = total
        self.approval = approval
        self.estimated_hours = estimated_hours
        self.started_at = utc_now()
        self.start = monotonic()
        self.render_start = self.render_end = self.verify_start = None
        self.last_console = self.last_checkpoint = -float("inf")
        self.last_width = 0
        self.reused = self.generated = self.verified = self.checked = self.retries = 0
        self.total_bytes = 0
        self.audio_seconds = 0.0
        self.failures = {}

    def snapshot(self, phase):
        now = monotonic()
        completed = self.reused + self.generated
        failed = len(self.failures)
        pending = self.total - completed - failed
        render_elapsed = (self.render_end or now) - self.render_start if self.render_start is not None else 0
        speed = self.generated * 60 / render_elapsed if render_elapsed > 0 else 0
        baseline = self.estimated_hours * 3600 / self.total
        seconds_per_item = (baseline * 25 + render_elapsed) / (25 + self.generated + failed)
        eta = None
        if phase in {"checking cache", "rendering"}:
            eta = round(pending * seconds_per_item)
        if phase == "verifying" and self.verified:
            eta = round((completed - self.verified) * (now - self.verify_start) / self.verified)
        return {
            "phase": phase, "approval": self.approval, "started_at": self.started_at, "updated_at": utc_now(),
            "completed": completed, "total": self.total, "failed": failed, "pending": pending,
            "percent": round(completed * 100 / self.total, 2), "reused": self.reused, "generated": self.generated,
            "cache_checked": self.checked, "verified": self.verified, "retries": self.retries,
            "elapsed_seconds": round(now - self.start, 1), "assets_per_minute": round(speed, 2),
            "eta_seconds": eta,
            "total_bytes": self.total_bytes, "audio_seconds": round(self.audio_seconds, 3),
            "failures": list(self.failures.values()),
        }

    def update(self, phase, *, force=False):
        now = monotonic()
        console = force or now - self.last_console >= 0.2
        checkpoint = force or now - self.last_checkpoint >= 2
        if not (console or checkpoint):
            return
        state = self.snapshot(phase)
        if checkpoint:
            atomic_write(self.root / "batch-progress.json", json_bytes(state))
            self.last_checkpoint = now
        if console:
            line = (
                f"{phase.title()} | {state['percent']:6.2f}% | {state['completed']:,}/{self.total:,} complete"
                f" | {state['failed']:,} failed | {clock(state['elapsed_seconds'])} elapsed"
                f" | ETA {clock(state['eta_seconds'])} | {state['assets_per_minute']:.1f} assets/min"
            )
            if phase == "checking cache":
                line += f" | {self.checked:,} checked"
            if phase == "verifying":
                line += f" | {self.verified:,} verified"
            if sys.stdout.isatty():
                print("\r" + line.ljust(self.last_width), end="", flush=True)
                self.last_width = len(line)
            else:
                print(line, flush=True)
            self.last_console = now

    def event(self, event, key, rows, error, attempt=None):
        if event == "retry":
            self.retries += 1
        entry = {"at": utc_now(), "event": event, "key": key, "error": str(error),
                 "requests": [{"chapter": row.chapter, "id": row.id} for row in rows]}
        if attempt is not None:
            entry["attempt"] = attempt
        with (self.root / "batch-errors.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(entry, ensure_ascii=False) + "\n")
        return entry

    def finish(self, phase):
        self.update(phase, force=True)
        if sys.stdout.isatty():
            print(flush=True)
        report = self.snapshot(phase)
        atomic_write(self.root / "batch-report.json", json_bytes(report))
        print(f"Run report: {self.root / 'batch-report.json'}", flush=True)
