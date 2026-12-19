"""Natural pace of the voice: long pauses are squeezed, the voice is a little faster, and word timings follow the REAL speech. Needs ffmpeg (like the rest of the suite)."""
from __future__ import annotations

import math
import struct
import sys
import wave
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import cast, pace, tts, voice_generator, voiceover  # noqa: E402

RATE = 24000


def tone_file(path: Path, segments: list[tuple[str, float]]) -> Path:
    """'s' = silence, 't' = tone; a fake voice with known pauses."""
    frames = bytearray()
    for kind, seconds in segments:
        for i in range(int(RATE * seconds)):
            frames += struct.pack("<h", 0 if kind == "s" else int(9000 * math.sin(2 * math.pi * 220 * i / RATE)))
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE)
        w.writeframes(bytes(frames))
    return path


# a sleepy voice: 0.8 s before the first word, a 1.0 s pause at the comma, a 0.9 s pause at the full stop, 1.1 s after the last word
SLEEPY = [("s", 0.8), ("t", 1.0), ("s", 1.0), ("t", 1.2), ("s", 0.9), ("t", 0.8), ("s", 1.1)]
TEXT = "एक दो तीन, चार पाँच छह। सात आठ नौ"


# ----------------------------------------------------------------------------- the pure rules
def test_squeeze_keeps_breaths_and_pulls_long_pauses_down():
    assert pace.squeeze(0.10) == pytest.approx(0.10)
    assert pace.squeeze(1.0) == pytest.approx(pace.PAUSE_CAP)
    assert pace.squeeze(0.2) < pace.squeeze(0.25) < pace.PAUSE_CAP + 1e-9


def test_plan_trims_the_edges_and_squeezes_the_pauses_inside():
    pieces = pace.plan(6.8, [(0.0, 0.8), (1.8, 2.8), (4.0, 4.9), (5.7, 6.8)])
    sil = [p for p in pieces if p["kind"] == "silence"]
    assert sil[0]["keep_b"] - sil[0]["keep_a"] == pytest.approx(pace.LEAD_KEEP)
    assert sil[-1]["keep_b"] - sil[-1]["keep_a"] == pytest.approx(pace.TAIL_KEEP["short"])
    assert all(p["keep_b"] - p["keep_a"] <= pace.PAUSE_CAP + 1e-9 for p in sil[1:-1])


def test_remap_is_monotonic_and_covers_the_clip():
    r = pace._remap_from(pace.plan(6.8, [(0.0, 0.8), (1.8, 2.8), (4.0, 4.9), (5.7, 6.8)]), 1.1, 6.8)
    times = [r.map(t / 10) for t in range(0, 69)]
    assert times == sorted(times) and r.new_duration < 6.8 / 1.1


def test_align_words_follows_punctuation_at_a_pause():
    words = pace.align_words(TEXT, [(0.0, 1.0), (1.2, 2.3), (2.6, 3.4)])
    assert len(words) == 9 and [w["text"] for w in words] == TEXT.split()
    assert words[2]["end"] <= 1.0 + 1e-6 and words[3]["start"] >= 1.2 - 1e-6  # the comma word closes the first stretch
    assert words[5]["end"] <= 2.3 + 1e-6 and words[6]["start"] >= 2.6 - 1e-6  # the full stop word closes the second
    assert pace.align_words("", [(0, 1)]) == [] and pace.align_words("a b", []) == []


# ----------------------------------------------------------------------------- real audio
def test_naturalize_squeezes_pauses_and_speeds_up(tmp_path):
    src = tone_file(tmp_path / "a.wav", SLEEPY)
    dst = tmp_path / "b.wav"
    r = pace.naturalize(src, dst, speed=1.1)
    new = pace.probe_duration(dst)
    assert new < 4.0 < pace.probe_duration(src)  # 6.8 s of sleepy voice -> about 3.5 s
    assert new == pytest.approx(r.new_duration, abs=0.15)
    inner = [b - a for a, b in pace.silences(dst)][:-1]
    assert all(x < 0.30 for x in inner)  # no long pause left inside the line


def test_regions_after_the_squeeze_match_the_words(tmp_path):
    src = tone_file(tmp_path / "a.wav", SLEEPY)
    dst = tmp_path / "b.wav"
    pace.naturalize(src, dst, speed=1.0)
    regions = pace.speech_regions(dst)
    assert len(regions) == 3 and regions[0][0] < 0.1


def test_a_silent_clip_is_only_converted(tmp_path):
    src = tone_file(tmp_path / "a.wav", [("s", 1.0)])
    pace.naturalize(src, tmp_path / "b.wav", speed=1.1)
    assert pace.probe_duration(tmp_path / "b.wav") > 0.5


# ----------------------------------------------------------------------------- inside tts.narrate
def _fake_gemini(monkeypatch):
    styles = []

    def fake(text, path, key, *, style="", voice=None):
        styles.append(style)
        tone_file(path, SLEEPY)
        return 6.8
    monkeypatch.setattr(tts, "_gemini", fake)
    monkeypatch.setattr(tts, "_plausible", lambda *a, **k: True)
    return styles


def test_narrate_gives_every_clip_a_natural_pace_and_matching_words(monkeypatch, tmp_path):
    _fake_gemini(monkeypatch)
    scenes = [{"narration": TEXT, "delivery": {"pause_after": "none"}}, {"narration": TEXT}]
    assert tts.narrate(scenes=scenes, voice="v", work_dir=tmp_path, rate="+0%", api_key="k") == "gemini"
    for s in scenes:
        assert s["duration_seconds"] < 4.0 and Path(s["audio_path"]).name.endswith(".wav") and "raw" not in s["audio_path"]
        assert [w["text"] for w in s["words"]] == TEXT.split() and s["words"][-1]["end"] <= s["duration_seconds"] + 0.01
    assert scenes[0]["duration_seconds"] < scenes[1]["duration_seconds"]  # pause_after "none" keeps less silence at the end


def test_story_mode_uses_a_gentler_speed(monkeypatch, tmp_path):
    _fake_gemini(monkeypatch)
    a, b = [{"narration": TEXT}], [{"narration": TEXT}]
    tts.narrate(scenes=a, voice="v", work_dir=tmp_path / "n", rate="+0%", api_key="k")
    tts.narrate(scenes=b, voice="v", work_dir=tmp_path / "s", rate="+0%", api_key="k", story=True)
    assert a[0]["duration_seconds"] < b[0]["duration_seconds"]


def test_speed_one_turns_the_speed_up_off_but_still_squeezes(monkeypatch, tmp_path):
    _fake_gemini(monkeypatch)
    s = [{"narration": TEXT}]
    tts.narrate(scenes=s, voice="v", work_dir=tmp_path, rate="+0%", api_key="k", speed=1.0)
    assert 3.4 < s[0]["duration_seconds"] < 4.3


def test_a_failing_pace_step_keeps_the_voice_as_it_was(monkeypatch, tmp_path):
    _fake_gemini(monkeypatch)
    monkeypatch.setattr(pace, "naturalize", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("ffmpeg gone")))
    s = [{"narration": TEXT}]
    assert tts.narrate(scenes=s, voice="v", work_dir=tmp_path, rate="+0%", api_key="k") == "gemini"
    assert s[0]["audio_path"].endswith(".raw.wav") and s[0]["duration_seconds"] == pytest.approx(6.8) and len(s[0]["words"]) == 9


def test_edge_voice_words_are_moved_through_the_same_time_map(monkeypatch, tmp_path):
    monkeypatch.setattr(tts, "_gemini", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("quota")))
    real = [("एक", 0.8, 1.2), ("दो", 1.2, 1.6), ("तीन,", 1.6, 1.8), ("चार", 2.8, 3.2), ("पाँच", 3.2, 3.6), ("छह।", 3.6, 4.0), ("सात", 4.9, 5.2), ("आठ", 5.2, 5.5), ("नौ", 5.5, 5.7)]

    def fake_edge(*, scenes, voice, work_dir, rate):
        for i, sc in enumerate(scenes):
            p = tone_file(work_dir / f"scene_{i:02d}.mp3.wav", SLEEPY)
            sc["audio_path"], sc["duration_seconds"], sc["words"] = str(p), 6.8, [{"text": t, "start": a, "end": b} for t, a, b in real]
    monkeypatch.setattr(voice_generator, "generate_all_scene_audio", fake_edge)
    s = [{"narration": TEXT}]
    assert tts.narrate(scenes=s, voice="v", work_dir=tmp_path, rate="+0%", api_key="k") == "edge"
    w = s[0]["words"]
    assert len(w) == 9 and w[0]["start"] < 0.2 and all(a["end"] <= b["start"] + 0.02 for a, b in zip(w, w[1:])) and s[0]["duration_seconds"] < 4.2


# ----------------------------------------------------------------------------- the director's notes
def test_the_directors_notes_ask_for_a_brisk_voice_and_a_saved_character_gets_its_own_voice_note(monkeypatch, tmp_path):
    styles = _fake_gemini(monkeypatch)
    cast.register_custom({"zippy": {"name": "Zippy", "voice": "quick, bright and a little breathless", "style": {"suit": "#112233"}}})
    scenes = [{"narration": "एक दो तीन चार पाँच", "cast": {"character": "zippy"}}, {"narration": "छह सात आठ नौ दस", "cast": {"character": "vee"}}]
    tts.narrate(scenes=scenes, voice="v", work_dir=tmp_path, rate="+0%", api_key="k")
    assert "brisk" in styles[0].lower() and "never drag" in styles[0]
    assert "spoken by Zippy: quick, bright and a little breathless" in styles[0] and "Zippy" not in styles[1]


def test_slow_pace_is_only_for_sad_lines():
    assert voiceover.clean_delivery({"tone": "hushed"}, "x")["pace"] == "normal"
    assert voiceover.clean_delivery({"tone": "dramatic"}, "x")["pace"] == "normal"
    assert voiceover.clean_delivery({"tone": "sad"}, "x")["pace"] == "slow"
    note = voiceover.delivery_note({"narration": "ठंड", "delivery": {"tone": "hushed", "pause_after": "long"}})
    assert "slow" not in note and "long pause" not in note
