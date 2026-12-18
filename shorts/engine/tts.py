"""Natural narration: Gemini TTS (human-like, directed delivery); the whole video falls back to edge-tts so the voice never changes mid-Short.

Voiceover and delivery are separate layers: the transcript sent to the voice is ONLY the scene's voiceover words; how to say them (tone, pace,
pause, stressed words from scene["delivery"], see engine/voiceover.py) goes in the labelled DIRECTOR'S NOTES block, which is never spoken.

Story Shorts (story=True) get three upgrades:
  * a storyteller delivery directive per scene mood (hushed in suspense, powerful in battle, tender in devotion),
  * silence trimming: leading and trailing silence of every scene is cut to a natural pause, so the pictures change right on the words,
  * word timings that follow the real speech region and pause at commas and full stops (Gemini gives no timings), which keeps the
    karaoke captions locked to the voice. edge-tts gives real word boundaries; those are only shifted by the trimmed amount.
"""
from __future__ import annotations

import base64
import os
import re
import subprocess
import time
import wave
from pathlib import Path
from typing import Any

from . import llm, voice_generator, voiceover

# Gemini TTS is a generative model: an instruction glued in front of the text is sometimes READ ALOUD (or makes the voice loop).
# So the direction lives in a clearly labelled "director's notes" block, the words to speak come after a TRANSCRIPT marker,
# and every clip is length-checked (see _plausible) with a final plain-text attempt that carries no instruction at all.
STYLE = "Natural, warm, conversational Hindi, like an excited young Indian storyteller talking to a friend, with real pauses and emphasis."
STORY_STYLE = ("A gifted Indian storyteller (katha vachak) narrating a gripping story in Hindi to a captivated audience. Deep feeling, never rushed, "
               "natural pauses at commas and full stops, stress on the key words. {mood}")
PROMPT_FRAME = (
    "Synthesize speech for the TRANSCRIPT below. The DIRECTOR'S NOTES describe only the delivery style: they are never spoken. "
    "Speak the TRANSCRIPT exactly once, word for word, add nothing and do not repeat any part of it.\n\n"
    "### DIRECTOR'S NOTES (do not speak)\n{style}\n\n### TRANSCRIPT (speak this only)\n{text}"
)
MOOD_STYLE = {
    "divine": "The moment is sacred and glowing: warm, reverent, full of wonder.",
    "battle": "The moment is intense war and danger: powerful, fast-rising, forceful.",
    "sorrow": "The moment is sad: soft, slow, heavy with emotion.",
    "mystery": "The moment is eerie and mysterious: low, hushed, slow.",
    "joy": "The moment is happy and playful: bright, smiling, light.",
    "suspense": "The moment is tense: hushed, slow, then a sharp rise on the question.",
    "calm": "The moment is calm: clear, gentle, steady.",
}
LEAD_KEEP, TAIL_KEEP = 0.10, 0.20  # seconds of natural pause kept around each line
PAUSE_CHARS = {",": 2.5, ";": 3.0, ":": 2.5, "\u2014": 3.0, "\u2026": 4.0, ".": 4.5, "?": 4.5, "!": 4.0, "\u0964": 4.5}


def _speech_weight(word: str) -> float:
    """Rough speaking time of a word: its letters (matras do not take time) plus the pause the punctuation after it causes."""
    letters = len(re.sub(r"[\u093e-\u094d\u0951-\u0957\u0962\u0963\u200c\u200d\s,;:.!?\u0964\u2026\u2014\"'()\u2018\u2019\u201c\u201d-]", "", word))
    return max(1.5, letters + 1.0) + max((PAUSE_CHARS.get(ch, 0.0) for ch in word[-2:]), default=0.0)


def _words(text: str, duration: float, start: float = 0.0, end: float | None = None) -> list[dict[str, Any]]:
    """Gemini gives no word timings: share the speech region by word weight (letters + punctuation pauses)."""
    ws = text.split()
    end = duration if end is None else end
    span = max(0.1, end - start)
    total = sum(_speech_weight(w) for w in ws) or 1.0
    t, out = start, []
    for w in ws:
        d = span * _speech_weight(w) / total
        out.append({"text": w, "start": round(t, 3), "end": round(t + d, 3)})
        t += d
    return out


def probe_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def measure_silence(path: Path, duration: float | None = None, noise_db: int = -42) -> tuple[float, float]:
    """(leading silence, trailing silence) in seconds, found with ffmpeg silencedetect."""
    duration = duration if duration is not None else probe_duration(path)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", f"silencedetect=noise={noise_db}dB:d=0.08", "-f", "null", "-"], capture_output=True, text=True)
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", r.stderr)]
    lead = tail = 0.0
    if starts and starts[0] <= 0.03 and ends:
        lead = max(0.0, ends[0])
    if starts and (len(starts) > len(ends) or (ends and ends[-1] >= duration - 0.03)):
        tail = max(0.0, duration - starts[-1])
        if starts[-1] <= 0.03 and not ends:  # the whole file is silent: leave it alone
            lead = tail = 0.0
    return lead, tail


def tighten(src: Path, dst: Path) -> tuple[float, float]:
    """Cuts the file's leading/trailing silence down to a natural pause. Returns (seconds removed at the start, new duration)."""
    dur = probe_duration(src)
    lead, tail = measure_silence(src, dur)
    cut_start = max(0.0, lead - LEAD_KEEP)
    cut_end = max(0.0, tail - TAIL_KEEP)
    new_dur = max(0.3, dur - cut_start - cut_end)
    r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{cut_start:.3f}", "-t", f"{new_dur:.3f}", "-i", str(src), "-ar", "48000", "-ac", "1", str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"silence trim failed: {r.stderr[-300:]}")
    return cut_start, probe_duration(dst)


_STAGE = re.compile(r"\[[^\]]{0,60}\]|\*[^*\n]{0,60}\*|\((?=[^)]*[A-Za-z])[^)\u0900-\u097f]{0,60}\)")
_LABEL = re.compile(r"^\s*(?:narrator|narration|voiceover|voice[- ]over|voice|scene\s*\d+|hook|cta|speaker)\s*[:\-\u2013]\s*", re.I)
_JUNK = re.compile(r"[#@_`~^|<>{}\\]|[\U0001F000-\U0001FAFF\u2600-\u27BF]")


def clean_for_speech(text: str) -> str:
    """What the voice may say: drops stage directions ([pause], *excited*, (sigh)), 'Narrator:' labels, emojis, hashtags and markdown,
    and removes a sentence or phrase the writer accidentally repeated back-to-back."""
    t = _LABEL.sub("", _STAGE.sub(" ", voiceover.strip_directions(text)))
    t = " ".join(_JUNK.sub(" ", t).split())
    parts = re.split(r"(?<=[.!?\u0964\u2026])\s+", t)
    out: list[str] = []
    for p in parts:
        if out and re.sub(r"\W+", "", p).lower() == re.sub(r"\W+", "", out[-1]).lower():
            continue  # same sentence twice in a row
        out.append(p)
    t = " ".join(out)
    ws = t.split()
    for n in range(min(8, len(ws) // 2), 2, -1):  # a run of 3+ words immediately repeated ("...ek raja tha ek raja tha ...")
        i = 0
        while i + 2 * n <= len(ws):
            if [w.lower() for w in ws[i:i + n]] == [w.lower() for w in ws[i + n:i + 2 * n]]:
                del ws[i + n:i + 2 * n]
            else:
                i += 1
    return " ".join(ws)


def _plausible(text: str, seconds: float) -> bool:
    """Spoken-instruction / looping detector: a clip far longer than its text can take is not just the text.
    Hindi storytelling runs ~1.6-3 words/second, so allow words/1.6 + 1.5 s."""
    words = len(text.split())
    return seconds <= words / 1.6 + 1.5 and seconds >= min(0.4, words * 0.08)


def _gemini(text: str, path: Path, key: str, *, style: str = STYLE, voice: str | None = None) -> float:
    models = os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts").split(",")
    voice = voice or os.environ.get("GEMINI_TTS_VOICE", "Puck")
    text = clean_for_speech(text)
    if not text:
        raise RuntimeError("nothing to speak")
    pcm: bytes | None = None
    last: Exception | None = None
    for model in models:
        for attempt in range(3):
            # last attempt: the bare transcript, with no instruction that could be spoken
            prompt = text if attempt == 2 else PROMPT_FRAME.format(style=style, text=text)
            body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
            try:
                data = llm._post(f"{llm.API_ROOT}/{model.strip()}:generateContent", body, key, 120)
                parts = data["candidates"][0]["content"]["parts"]
                got = base64.b64decode(next(p["inlineData"]["data"] for p in parts if p.get("inlineData")))  # only the audio part
                seconds = len(got) / 48000
                if not _plausible(text, seconds):  # the voice read the instruction, or looped: throw it away and try again
                    last = RuntimeError(f"voice clip {seconds:.1f}s does not fit {len(text.split())} words (spoken instruction or repeat)")
                    print(f"      Voice clip rejected: {last}")
                    continue
                pcm = got
                break
            except Exception as e:  # noqa: BLE001
                last = e
                if getattr(e, "code", 0) in (400, 401, 403, 404) or attempt == 2:
                    break  # waiting will not help: try the next model
                time.sleep(25 * (attempt + 1))  # free tier allows only a few per minute
        if pcm:
            break
    if not pcm:
        raise last or RuntimeError("Gemini TTS returned no audio")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(pcm)
    return len(pcm) / 48000


def narrate(*, scenes: list[dict[str, Any]], voice: str, work_dir: Path, rate: str, api_key: str, story: bool = False, story_voice: str | None = None, story_rate: str | None = None) -> str:
    """Fills every scene with audio_path, duration_seconds and words. Returns the engine used ("gemini" or "edge")."""
    work_dir.mkdir(parents=True, exist_ok=True)
    for s in scenes:  # captions and voice must use the same, cleaned text
        s["narration"] = clean_for_speech(s["narration"]) or s["narration"]
    try:
        for i, s in enumerate(scenes):
            raw = work_dir / f"scene_{i:02d}.raw.wav" if story else work_dir / f"scene_{i:02d}.wav"
            # the delivery note is part of the DIRECTOR'S NOTES block (never spoken); the transcript is only the voiceover
            style = (STORY_STYLE.format(mood=MOOD_STYLE.get(s.get("mood", "calm"), MOOD_STYLE["calm"])) if story else STYLE) + " " + voiceover.delivery_note(s)
            d = _gemini(s["narration"], raw, api_key, style=style, voice=story_voice or os.environ.get("GEMINI_STORY_VOICE", "Charon") if story else None)
            if story:
                final = work_dir / f"scene_{i:02d}.wav"
                cut, d = tighten(raw, final)
                s.update(audio_path=str(final), duration_seconds=d, words=_words(s["narration"], d, LEAD_KEEP, max(LEAD_KEEP + 0.2, d - TAIL_KEEP)))
            else:
                s.update(audio_path=str(raw), duration_seconds=d, words=_words(s["narration"], d))
        print("      Voice: Gemini TTS" + (" (storyteller, silence-trimmed)" if story else ""))
        return "gemini"
    except Exception as e:  # noqa: BLE001
        print(f"      Gemini voice failed ({type(e).__name__}); using edge-tts")
    voice_generator.generate_all_scene_audio(scenes=scenes, voice=voice, work_dir=work_dir, rate=(story_rate or rate) if story else rate)
    if story:
        for i, s in enumerate(scenes):
            final = work_dir / f"scene_{i:02d}.wav"
            cut, d = tighten(Path(s["audio_path"]), final)
            words = [{**w, "start": round(max(0.0, w["start"] - cut), 3), "end": round(max(0.0, w["end"] - cut), 3)} for w in s["words"]]
            if len(words) < 0.6 * len(s["narration"].split()):  # the service sent whole sentences, not words: estimate instead, so captions stay word-by-word
                words = _words(s["narration"], d, LEAD_KEEP, max(LEAD_KEEP + 0.2, d - TAIL_KEEP))
            s.update(audio_path=str(final), duration_seconds=d, words=words)
    return "edge"


def speed_scene(scene: dict[str, Any], factor: float, out: Path) -> None:
    """Plays one scene's voice `factor` times faster (pitch kept) and rescales its word timings."""
    if factor <= 1.001:
        return
    r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", scene["audio_path"], "-filter:a", f"atempo={factor:.4f}", "-ar", "48000", "-ac", "1", str(out)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"speed-up failed: {r.stderr[-200:]}")
    scene["audio_path"] = str(out)
    scene["duration_seconds"] = probe_duration(out)
    scene["words"] = [{**w, "start": round(w["start"] / factor, 3), "end": round(w["end"] / factor, 3)} for w in scene["words"]]
