import base64

from brandmedia import content, fallback, voicelayer as vl
from engine import llm, tts

REAL_GEMINI = tts._gemini  # conftest replaces it for every test
SCRIPT = "राजू भैया की दुकान बहुत अच्छी थी, लेकिन ग्राहक रोज़ कम होते जा रहे थे।"


def test_only_spoken_words_survive():
    assert vl.clean_line("Ara: (smiling) नमस्ते दोस्तों! [pause] आज एक टिप #marketing") == "नमस्ते दोस्तों! आज एक टिप।"
    assert vl.clean_line("Speak slowly and warmly. दुकान का बोर्ड बड़ा रखें") == "दुकान का बोर्ड बड़ा रखें।"
    assert vl.clean_line("Website slow है तो ग्राहक चले जाते हैं।") == "Website slow है तो ग्राहक चले जाते हैं।"
    for bank in (fallback.REELS, fallback.STORIES):
        for r in bank.values():
            for s in r["scenes"]:
                assert vl.clean_line(s["voice"]).split() == s["voice"].split()


def test_spoken_instructions_are_detected():
    assert vl.compare(SCRIPT, SCRIPT).problem() is None
    for heard in ("Speak like a friendly young person. " + SCRIPT, SCRIPT + " Do not leave long pauses.", SCRIPT + " " + SCRIPT):
        assert vl.compare(SCRIPT, heard).problem()


def _run(monkeypatch, tmp_path, check):
    prompts = []

    def post(url, body, key, timeout):
        prompts.append(body["contents"][0]["parts"][0]["text"])
        pcm = base64.b64encode(b"\x01\x00" * 24000 * 5).decode()
        return {"candidates": [{"content": {"parts": [{"inlineData": {"data": pcm}}]}}]}
    monkeypatch.setattr(llm, "_post", post)
    REAL_GEMINI(SCRIPT, tmp_path / "a.wav", "k", lock={}, check=check)
    return prompts


def test_rejected_or_unheard_clips_are_remade(monkeypatch, tmp_path):
    answers = ["extra words", None]
    assert len(_run(monkeypatch, tmp_path, lambda p, t: answers.pop(0))) == 2
    prompts = _run(monkeypatch, tmp_path, lambda p, t: tts.UNVERIFIED)
    assert len(prompts) == 2 and prompts[1] == SCRIPT  # no notes: nothing to read out
    prompts = _run(monkeypatch, tmp_path, lambda p, t: "extra words")
    assert len(prompts) == 3 and prompts[2] == SCRIPT


def test_profile_is_clamped():
    p = vl.Profile.load({"reel_voice_speed": 9, "reel_voice_pitch": "abc", "reel_edge_pitch": "-99Hz"}, env={})
    assert p.speed == 1.15 and p.pitch == -1.0 and p.edge_pitch == "-20Hz"


def test_model_scripts_are_cleaned():
    scenes = [{"screen": "a", "voice": "(हँसते हुए) दुकान का बोर्ड बड़ा रखें"}] * 4
    out = content.clean_reel({"note": "बोर्ड बड़ा रखना क्यों ज़रूरी है, यह बताया", "scenes": scenes})
    assert out["scenes"][0]["voice"] == "दुकान का बोर्ड बड़ा रखें।"
