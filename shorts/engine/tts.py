"""Natural narration: Gemini TTS (human-like, directed delivery); the whole video falls back to edge-tts so the voice never changes mid-Short."""
from __future__ import annotations

import base64
import os
import time
import wave

from . import llm, voice_generator

STYLE = "Say in natural, warm, conversational Hindi, like an excited young Indian storyteller talking to a friend, with real pauses and emphasis: "


def _words(text, duration):
    """Gemini gives no word timings: share the time by word length."""
    ws = text.split()
    total, t, out = sum(len(w) + 2 for w in ws) or 1, 0.0, []
    for w in ws:
        d = duration * (len(w) + 2) / total
        out.append({"text": w, "start": t, "end": t + d})
        t += d
    return out


def _gemini(text, path, key):
    model = os.environ.get("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
    voice = os.environ.get("GEMINI_TTS_VOICE", "Puck")
    body = {"contents": [{"parts": [{"text": STYLE + text}]}], "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
    for attempt in range(4):
        try:
            data = llm._post(f"{llm.API_ROOT}/{model}:generateContent", body, key, 120)
            pcm = base64.b64decode(data["candidates"][0]["content"]["parts"][0]["inlineData"]["data"])
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(25 * (attempt + 1))  # free tier allows only a few per minute
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(pcm)
    return len(pcm) / 48000


def narrate(*, scenes, voice, work_dir, rate, api_key):
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        for i, s in enumerate(scenes):
            path = work_dir / f"scene_{i:02d}.wav"
            d = _gemini(s["narration"], path, api_key)
            s.update(audio_path=str(path), duration_seconds=d, words=_words(s["narration"], d))
        print("      Voice: Gemini TTS")
    except Exception as e:  # noqa: BLE001
        print(f"      Gemini voice failed ({type(e).__name__}); using edge-tts")
        voice_generator.generate_all_scene_audio(scenes=scenes, voice=voice, work_dir=work_dir, rate=rate)
