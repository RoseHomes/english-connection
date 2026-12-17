"""Audio cache and view regressions without TTS or external services."""
from types import SimpleNamespace

import pytest

from backend import media
from scripts import audio_generation as worker
from scripts.audio_recipes import Clip, json_bytes, pronunciation_text, sentences, spoken_spelling


def test_spelling_literal_letter_names_and_explicit_initials():
    assert spoken_spelling("A", "letter_name") == "eɪ"
    assert spoken_spelling("S U N   H A T", "spelling") == "ɛs, ju, ɛn,, eɪtʃ, eɪ, ti"
    assert pronunciation_text("She says M-I-N-A. A is a vowel letter.") == (
        "She says M, I, N, A. A, is a vowel letter."
    )
    assert pronunciation_text("She read the letter yesterday. I read every day.") == (
        "She red the letter yesterday. I read every day."
    )
    assert sentences("It starts at 10 a.m. Bangkok time. Adults pay twelve dollars.") == (
        "It starts at 10 a.m. Bangkok time.", "Adults pay twelve dollars."
    )


def test_render_resumes_retries_and_rebuilds_corrupt_cache(tmp_path, monkeypatch):
    attempts = []
    monkeypatch.setattr(worker.time, "sleep", lambda _: None)
    clip = Clip("af_heart", ("apple",))
    key = clip.key("fixture")

    def render(item):
        attempts.append(item)
        if len(attempts) == 1:
            raise OSError("interrupted render")
        return b"audio bytes", {"seconds": 1, "cues": []}

    renderer = SimpleNamespace(render=render)
    expected = worker.generate(tmp_path, key, clip, renderer)
    restarted = SimpleNamespace(render=lambda _: pytest.fail("Completed audio should be reused"))
    assert worker.generate(tmp_path, key, clip, restarted) == expected
    assert len(attempts) == 2
    worker.asset_path(tmp_path, key, "mp3").write_bytes(b"incomplete")
    assert worker.generate(tmp_path, key, clip, renderer) == expected
    assert len(attempts) == 3


def test_approval_rejects_wrong_recipe_and_changed_samples(tmp_path):
    args = SimpleNamespace(approve_samples="approved", samples=tmp_path)
    audio = tmp_path / "sample.mp3"
    audio.write_bytes(b"approved sample")
    manifest = {"approval": "approved", "fingerprint": "recipe", "samples": [
        {"sample": "sample", "sha256": worker.digest_bytes(audio.read_bytes())},
    ]}
    (tmp_path / "review.json").write_bytes(json_bytes(manifest))
    worker.require_approval(args, "approved", "recipe")
    with pytest.raises(ValueError, match="does not match"):
        worker.require_approval(args, "approved", "new recipe")
    with pytest.raises(ValueError, match="Supply the approved"):
        worker.require_approval(args, "different plan", "recipe")
    audio.write_bytes(b"replacement")
    with pytest.raises(ValueError, match="sample changed"):
        worker.require_approval(args, "approved", "recipe")


def test_managed_audio_view_only_links_cues_for_reading(tmp_path, monkeypatch):
    monkeypatch.setattr(media, "AUDIO_ROOT", tmp_path)
    monkeypatch.setenv("EC_AUDIO_STORE", "local")
    key = "tts-v1/" + "a" * 64 + ".mp3"
    target = tmp_path / key
    assert media.audio_target("b" * 64, "fixture", ("ready", key)) is None
    target.parent.mkdir()
    target.write_bytes(b"fixture")
    (target.parent / (target.stem + ".cues.json")).write_text("[]", encoding="utf-8")
    row = ("ready", key)
    assert media.audio_target("b" * 64, "fixture", row) == (target, "audio/mpeg")
    assert media.audio_target("b" * 64, "fixture", ("pending", key)) is None
    assert media.audio_target("b" * 64, "fixture", ("ready", "../outside.mp3")) is None
    assert "audio_cues_url" not in media.media_view("ec-v01-u01", "b" * 64, "fixture", row)
    assert "/readings/passage/audio-cues?" in media.media_view(
        "ec-v01-u01", "b" * 64, "fixture", row, reading_id="passage"
    )["audio_cues_url"]

def test_publication_retries_a_lost_upload_response_and_verifies_object(monkeypatch):
    import httpx

    from scripts import publish_audio

    monkeypatch.setenv("EC_AUDIO_STORE", "https://example.supabase.co/storage/v1/object/public/audio")
    monkeypatch.setenv("EC_AUDIO_UPLOAD_KEY", "test-secret")
    monkeypatch.setattr(worker.time, "sleep", lambda _: None)
    events = []

    def storage(request):
        if request.method == "POST":
            events.append("upload")
            assert request.headers["x-upsert"] == "false"
            assert request.headers["apikey"] == "test-secret"
            if len(events) == 1:
                raise httpx.ReadError("connection dropped before response")
            return httpx.Response(409)
        events.append("public read")
        assert "apikey" not in request.headers
        return httpx.Response(200, content=b"verified MP3")

    target = publish_audio.SupabaseAudio()
    target.close()
    with httpx.Client(transport=httpx.MockTransport(storage)) as client:
        target.client = client
        target.put("tts-v1/fixture.mp3", b"verified MP3", "audio/mpeg")
    assert events == ["upload", "upload", "public read"]


def test_storage_upload_resumes_from_verified_receipts(tmp_path):
    from scripts import publish_audio

    approvals = {"first": b"first approved MP3", "second": b"second approved MP3"}
    cache = tmp_path / worker.ASSET_NAMESPACE
    cache.mkdir()
    assets = {}
    for key, payload in approvals.items():
        (cache / f"{key}.mp3").write_bytes(payload)
        assets[key] = {"sha256": worker.digest_bytes(payload), "bytes": len(payload), "cues": []}
    objects = {}
    uploads = []
    first_pass = True

    def put(key, payload, mime):
        uploads.append(key)
        if key.endswith("/second.mp3") and first_pass:
            raise OSError("fixture connection failure")
        objects[key] = len(payload)

    target = SimpleNamespace(origin="https://example.test/audio", put=put)
    args = SimpleNamespace(cache=tmp_path, upload_workers=1)
    with pytest.raises(ValueError, match="Some uploads failed"):
        publish_audio.upload_assets(args, target, assets, {}, report={})
    first_pass = False
    report = {}
    publish_audio.upload_assets(args, target, assets, objects, report=report)
    assert report["reused"] == report["uploaded_this_run"] == 1
    assert report["completed"] == 2 and not report["failures"]
    assert uploads == ["tts-v1/first.mp3", "tts-v1/second.mp3", "tts-v1/second.mp3"]
