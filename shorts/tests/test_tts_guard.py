"""Voice must speak only the narration: never the style instruction, never a loop."""
import base64
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import llm, tts  # noqa: E402

REAL_GEMINI = tts._gemini  # conftest replaces tts._gemini for every test: keep the real one


def test_clean_for_speech_removes_directions_and_repeats():
    assert tts.clean_for_speech("[pause] Narrator: Ek raja tha. Ek raja tha. *excited* Wo bahut bahadur tha 🔥 #Shorts") == "Ek raja tha. Wo bahut bahadur tha Shorts"
    assert tts.clean_for_speech("वह राजा था वह राजा था वह राजा था और बहुत बहादुर था") == "वह राजा था और बहुत बहादुर था"
    assert tts.clean_for_speech("राजन, रास्ता लंबा है।") == "राजन, रास्ता लंबा है।"


def test_plausible_rejects_spoken_instruction_or_loop():
    text = " ".join(f"शब्द{chr(0x0915 + i)}" for i in range(15))
    assert tts._plausible(text, 6.0)
    assert not tts._plausible(text, 16.0)  # instruction read aloud / repeated
    assert not tts._plausible(text, 0.1)


def _audio(seconds: float) -> dict:
    pcm = b"\x01\x00" * int(24000 * seconds)
    return {"candidates": [{"content": {"parts": [{"inlineData": {"data": base64.b64encode(pcm).decode()}}]}}]}


def test_gemini_retries_when_instruction_is_spoken(monkeypatch, tmp_path):
    text = " ".join(f"शब्द{chr(0x0915 + i)}" for i in range(15))
    prompts, clips = [], [20.0, 6.0]  # first clip too long (instruction spoken), second fine

    def fake_post(url, body, key, timeout):
        prompts.append(body["contents"][0]["parts"][0]["text"])
        return _audio(clips.pop(0))

    monkeypatch.setattr(llm, "_post", fake_post)
    monkeypatch.setattr(tts.time, "sleep", lambda s: None)
    d = REAL_GEMINI(text, tmp_path / "a.wav", "k")
    assert abs(d - 6.0) < 0.1 and len(prompts) == 2
    assert "DIRECTOR'S NOTES (do not speak)" in prompts[0] and text in prompts[0]


def test_gemini_last_attempt_has_no_instruction(monkeypatch, tmp_path):
    text = " ".join(f"शब्द{chr(0x0915 + i)}" for i in range(15))
    prompts, clips = [], [20.0, 20.0, 6.0]

    def fake_post(url, body, key, timeout):
        prompts.append(body["contents"][0]["parts"][0]["text"])
        return _audio(clips.pop(0))

    monkeypatch.setattr(llm, "_post", fake_post)
    monkeypatch.setattr(tts.time, "sleep", lambda s: None)
    REAL_GEMINI(text, tmp_path / "a.wav", "k")
    assert prompts[2] == text  # bare transcript: nothing that could be read out
