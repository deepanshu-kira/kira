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
    assert ".raw" in s[0]["audio_path"] or s[0]["audio_path"].endswith((".lvl.wav", ".even.wav")), "the clip is the voice as made (only the level may change)"
    assert s[0]["duration_seconds"] == pytest.approx(6.8, abs=0.8) and len(s[0]["words"]) == 9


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
    assert "Zippy" not in styles[0] and "same single narrator" in styles[0], "default: ONE narrator, no per-character voice (it made one Short sound like several people)"
    styles.clear()
    tts.narrate(scenes=scenes, voice="v", work_dir=tmp_path / "b", rate="+0%", api_key="k", character_voices=True)
    assert "spoken by Zippy: quick, bright and a little breathless" in styles[0] and "Zippy" not in styles[1]


def test_slow_pace_is_only_for_sad_lines():
    assert voiceover.clean_delivery({"tone": "hushed"}, "x")["pace"] == "normal"
    assert voiceover.clean_delivery({"tone": "dramatic"}, "x")["pace"] == "normal"
    assert voiceover.clean_delivery({"tone": "sad"}, "x")["pace"] == "slow"
    note = voiceover.delivery_note({"narration": "ठंड", "delivery": {"tone": "hushed", "pause_after": "long"}})
    assert "slow" not in note and "long pause" not in note


# ------------------------------------------------------------------ v5.21: one voice for the whole Short
def _tone_wav(path, seconds, freq=220, vol=0.2):
    import math, struct, wave
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000)
        w.writeframes(b"".join(struct.pack("<h", int(32767 * vol * math.sin(2 * math.pi * freq * i / 24000))) for i in range(int(24000 * seconds))))


def test_one_model_and_one_voice_for_every_scene(monkeypatch):
    """The first model that answers is the only one used afterwards; a failing locked model is retried, never swapped for another one."""
    import base64
    from engine import llm
    REAL = tts.__dict__.get("_REAL_GEMINI")
    import importlib
    real = importlib.import_module("engine.tts")
    monkeypatch.undo()  # conftest replaces tts._gemini; reload the real function
    src = importlib.reload(real)
    seen = []
    pcm = base64.b64encode(b"\x01\x00" * 24000 * 5).decode()

    def post(url, body, key, timeout):
        model = url.rsplit("/", 1)[1].split(":")[0]
        seen.append((model, body["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"]))
        if model == "m1" and len(seen) >= 3:  # the first model fails later on
            raise llm.LLMError(503, "busy") if hasattr(llm, "LLMError") else RuntimeError("busy")
        return {"candidates": [{"content": {"parts": [{"inlineData": {"data": pcm}}]}}]}

    monkeypatch.setattr(llm, "_post", post)
    monkeypatch.setattr(src.time, "sleep", lambda s: None)
    monkeypatch.setenv("GEMINI_TTS_MODEL", "m1,m2")
    src._ACTIVE_LOCK.clear()
    text = "एक दो तीन चार पाँच छह सात आठ नौ दस"
    import tempfile, pathlib
    d = pathlib.Path(tempfile.mkdtemp())
    for i in range(2):
        try:
            src._gemini(text, d / f"{i}.wav", "k", voice="Puck")
        except Exception:
            pass
    assert {m for m, _ in seen} == {"m1"}, "m2 is never used once m1 answered"
    assert {v for _, v in seen} == {"Puck"}


def test_even_pace_eases_every_scene_toward_the_same_speed(monkeypatch, tmp_path):
    from engine import tts as t
    scenes = []
    for i, secs in enumerate((8.0, 4.0)):  # same 10 words: one scene is slow (1.25 w/s), the other fast (2.5 w/s)
        p = tmp_path / f"s{i}.wav"; _tone_wav(p, secs)
        scenes.append({"narration": "एक दो तीन चार पाँच छह सात आठ नौ दस", "audio_path": str(p), "duration_seconds": secs, "words": [{"text": "x", "start": 0.0, "end": secs}]})
    monkeypatch.setattr(t, "speech_wps", lambda path, text: 1.25 if "s0" in str(path) else 2.5)
    f = t.even_pace(scenes, tmp_path, 2.7)
    assert f[0] == pytest.approx(1.20, abs=0.01), "slow scene is sped up, but never more than 20%"
    assert f[1] == pytest.approx(1.08, abs=0.01)
    assert scenes[0]["duration_seconds"] < 8.0 and scenes[1]["duration_seconds"] < 4.0


def test_level_volume_gives_every_scene_the_same_loudness(tmp_path):
    from engine import tts as t
    scenes = []
    for i, vol in enumerate((0.03, 0.5)):
        p = tmp_path / f"v{i}.wav"; _tone_wav(p, 1.5, vol=vol)
        scenes.append({"audio_path": str(p)})
    t.level_volume(scenes, tmp_path, target_db=-19.0)
    import re, subprocess
    def mean(p):
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", p, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True)
        return float(re.search(r"mean_volume: (-?[\d.]+) dB", r.stderr).group(1))
    a, b = (mean(s["audio_path"]) for s in scenes)
    assert abs(a - b) < 2.5 and -22 < a < -16, (a, b)
