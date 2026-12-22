from engine import tts, voiceprefs

BASE = {"voice_speed": 1.1, "voice_pause_cap": 0.3, "reel_voice_speed": 1.05, "voice": {"hi": "hi-IN-MadhurNeural"}}


def test_nothing_saved_changes_nothing(monkeypatch):
    monkeypatch.setattr(voiceprefs, "fetch", lambda kind: {})
    assert voiceprefs.reel_settings(BASE) == BASE
    seen = {}
    monkeypatch.setattr(tts, "narrate", lambda **k: seen.update(k) or "edge")
    voiceprefs.narrate(voiceprefs.short_settings(BASE), scenes=[], voice="v", work_dir=".")
    assert seen == {"scenes": [], "voice": "v", "work_dir": ".", "notes": False}  # no notes to read aloud


def test_saved_values_are_used(monkeypatch):
    monkeypatch.setattr(voiceprefs, "fetch", lambda kind: {"voice": "Kore", "speed": 1.0, "pitch": -2, "pause": 0.4})
    r = voiceprefs.reel_settings(BASE)
    assert r["reel_voice"] == "Kore" and r["reel_voice_speed"] == 1.0 and r["reel_edge_pitch"] == "-8Hz" and r["voice"]["hi"].endswith("SwaraNeural")
    seen = {}
    monkeypatch.setattr(tts, "narrate", lambda **k: seen.update(k) or "edge")
    s = voiceprefs.short_settings(BASE)
    voiceprefs.narrate(s, scenes=[], voice="v", work_dir=".")
    assert s["voice_speed"] == 1.0 and s["voice_pause_cap"] == 0.4 and seen["gemini_voice"] == "Kore" and seen["edge_pitch"] == "-8Hz"
