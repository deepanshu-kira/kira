"""Natural narration: Gemini TTS (human-like, directed delivery); the whole video falls back to edge-tts so the voice never changes mid-Short.

Voiceover and delivery are separate layers: the transcript sent to the voice is ONLY the scene's voiceover words; how to say them (tone, pace,
pause, stressed words from scene["delivery"], see engine/voiceover.py) goes in the labelled DIRECTOR'S NOTES block, which is never spoken.

Natural pace (every Short, engine/pace.py): a generative voice leaves 0.5 to 1.2 s of silence at every comma and full stop and speaks slowly, which sounds
sleepy and robotic. After each clip is made, `pace.naturalize` squeezes every long pause to a short breath, trims the clip edges (the tail follows the line's
`pause_after`) and speeds the voice up a little with the pitch kept. Word timings are then laid over the REAL speech stretches of the new clip
(Gemini gives no timings; edge-tts word boundaries are moved through the same time map), so the captions and on-screen beats stay locked to the voice.
Settings: `voice_speed` / `story_voice_speed` (1.0 = off, default 1.10 / 1.06) and `voice_pause_cap` (longest pause inside a line, seconds, default 0.30).
Story Shorts (story=True) also get a storyteller delivery directive per scene mood (hushed in suspense, powerful in battle, tender in devotion).
A saved character (engine/characters.py) who speaks a scene gives the voice a note about how THEY sound.
"""
from __future__ import annotations

import base64
import os
import re
import subprocess
import time
import wave
from pathlib import Path
from typing import Any, Callable

from . import cast, llm, pace, voice_generator, voiceover

# Gemini TTS is a generative model: an instruction glued in front of the text is sometimes READ ALOUD (or makes the voice loop).
# So the direction lives in a clearly labelled "director's notes" block, the words to speak come after a TRANSCRIPT marker,
# and every clip is length-checked (see _plausible) with a final plain-text attempt that carries no instruction at all.
STYLE = ("Natural, warm, conversational Hindi, like an excited young Indian creator talking to a friend. Brisk and lively, flowing from word to word, "
         "only a tiny breath at commas and full stops, never drag and never leave a long pause; stress the key words.")
STORY_STYLE = ("A gifted Indian storyteller (katha vachak) narrating a gripping story in Hindi to a captivated audience. Deep feeling but flowing and brisk, "
               "only a tiny breath at commas and full stops, never drag and never leave a long pause, stress on the key words. {mood}")
# One narrator for the WHOLE video: every line repeats the same identity, so the model does not drift to a different-sounding speaker between scenes.
IDENTITY = ("The same single narrator speaks every line of this video: the same adult voice, pitch, accent, energy and microphone distance in all of them. "
            "Only the feeling changes from line to line, never the voice.")
TARGET_WPS = {"short": 2.7, "story": 2.35}  # Hindi words per second of real speech; every scene is eased toward it so the pace is even
PROMPT_FRAME = (
    "Synthesize speech for the TRANSCRIPT below. The DIRECTOR'S NOTES describe only the delivery style: they are never spoken. "
    "Speak the TRANSCRIPT exactly once, word for word, add nothing and do not repeat any part of it.\n\n"
    "### DIRECTOR'S NOTES (do not speak)\n{style}\n\n### TRANSCRIPT (speak this only)\n{text}"
)
MOOD_STYLE = {
    "divine": "The moment is sacred and glowing: warm, reverent, full of wonder.",
    "battle": "The moment is intense war and danger: powerful, fast-rising, forceful.",
    "sorrow": "The moment is sad: soft and heavy with emotion.",
    "mystery": "The moment is eerie and mysterious: low and hushed.",
    "joy": "The moment is happy and playful: bright, smiling, light.",
    "suspense": "The moment is tense: hushed, then a sharp rise on the question.",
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


_ACTIVE_LOCK: dict[str, Any] = {}  # the lock of the video being narrated (set by `narrate`)


UNVERIFIED = "unverified"  # a `check` answers this when it could not listen


def _write_wav(path: Path, pcm: bytes) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(pcm)


def _gemini(text: str, path: Path, key: str, *, style: str = STYLE, voice: str | None = None, lock: dict[str, Any] | None = None,
            check: Callable[[Path, str], str | None] | None = None, notes: bool = True) -> float:
    """notes=False: ONLY the transcript is sent, so there is no instruction the voice could read aloud.
    `lock` is shared by every scene of one video: the first model that answers is the ONLY one used for the rest (a different model sounds like a different person)."""
    lock = lock if lock is not None else _ACTIVE_LOCK
    models = [lock["model"]] if lock.get("model") else os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts").split(",")
    voice = voice or os.environ.get("GEMINI_TTS_VOICE", "Puck")
    text = clean_for_speech(text)
    if not text:
        raise RuntimeError("nothing to speak")
    pcm: bytes | None = None
    last: Exception | None = None
    for model in models:
        force_bare = False
        for attempt in range(3):
            # last attempt: the bare transcript, with no instruction that could be spoken
            bare = not notes or force_bare or attempt == 2
            prompt = text if bare else PROMPT_FRAME.format(style=style, text=text)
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
                if check is not None and (not bare or not notes):  # listen: is it the script and nothing else?
                    try:
                        _write_wav(path, got)
                        why = check(path, text)
                    except Exception as e:  # noqa: BLE001
                        print(f"      Voice check failed ({type(e).__name__}); making the clip without delivery notes")
                        why = UNVERIFIED
                    if why == UNVERIFIED and not notes:
                        why = None  # could not listen, but nothing except the script was sent
                    if why:
                        force_bare = why == UNVERIFIED
                        last = RuntimeError(f"voice clip rejected: {why}")
                        continue
                pcm = got
                lock["model"] = model.strip()
                if bare and notes:
                    lock["bare"] = lock.get("bare", 0) + 1  # this line had to be made without the delivery notes
                break
            except Exception as e:  # noqa: BLE001
                last = e
                if getattr(e, "code", 0) in (400, 401, 403, 404) or attempt == 2:
                    break  # waiting will not help: try the next model
                time.sleep(25 * (attempt + 1))  # free tier allows only a few per minute (a locked model is waited for, not swapped)
        if pcm:
            break
    if not pcm:
        raise last or RuntimeError("Gemini TTS returned no audio")
    _write_wav(path, pcm)
    return len(pcm) / 48000


def _natural(src: Path, dst: Path, scene: dict[str, Any], *, speed: float, pause_cap: float = pace.PAUSE_CAP,
             edge_words: list[dict[str, Any]] | None = None) -> tuple[float, list[dict[str, Any]]]:
    """Natural pace for one clip: long pauses squeezed, edges trimmed (the tail follows the line's pause_after), voice sped up by `speed`.
    Returns (new duration, word timings measured on the NEW clip). `edge_words` = real word times of the old clip (edge-tts); they are moved through the time map.
    Any failure raises: the caller then keeps the clip as it was."""
    text = scene["narration"]
    tail = pace.TAIL_KEEP.get(voiceover.clean_delivery(scene.get("delivery"), text, scene.get("mood"))["pause_after"], pace.TAIL_KEEP["short"])
    remap = pace.naturalize(src, dst, speed=speed, pause_cap=pause_cap, tail_keep=tail)
    d = probe_duration(dst)
    if edge_words and len(edge_words) >= 0.6 * len(text.split()):  # the service gave real word times: keep them, just move them
        words = [{**w, "start": round(remap.map(w["start"]), 3), "end": round(max(remap.map(w["end"]), remap.map(w["start"]) + 0.02), 3)} for w in edge_words]
    else:
        words = pace.align_words(text, pace.speech_regions(dst, duration=d), fallback_span=(pace.LEAD_KEEP, max(pace.LEAD_KEEP + 0.2, d - tail)))
    return d, words


def _voice_note(scene: dict[str, Any]) -> str:
    """For a saved character: how THEY sound, as one more sentence of the director's notes (never spoken).
    Off by default (`character_voices`): different voice descriptions per character made one Short sound like several narrators."""
    prof = cast.CUSTOM.get((scene.get("cast") or {}).get("character") or "")
    if not prof or not prof.get("voice"):
        return ""
    return f" This line is spoken by {prof.get('name', 'the character')}: {prof['voice']}."


def speech_wps(path: Path, text: str) -> float:
    """Words per second of REAL speech in a clip (the pauses do not count)."""
    d = probe_duration(path)
    spoken = sum(b - a for a, b in pace.speech_regions(path, duration=d)) or d
    return len(text.split()) / max(0.3, spoken)


def even_pace(scenes: list[dict[str, Any]], work_dir: Path, target: float, *, lo: float = 0.94, hi: float = 1.20) -> list[float]:
    """Every scene is eased toward the same speaking speed (words per second of real speech), so a line is never noticeably slower or faster than its neighbours.
    The change per scene is limited to [lo, hi] (pitch kept). Returns the factors used. Never raises: a scene that cannot be measured stays as it is."""
    out: list[float] = []
    for i, s in enumerate(scenes):
        f = 1.0
        try:
            wps = speech_wps(Path(s["audio_path"]), s["narration"])
            f = max(lo, min(hi, target / wps)) if wps > 0 else 1.0
            if abs(f - 1.0) >= 0.04:
                speed_scene(s, f, work_dir / f"scene_{i:02d}.even.wav")
            else:
                f = 1.0
        except Exception as e:  # noqa: BLE001
            print(f"      Even pace skipped for scene {i + 1} ({type(e).__name__})")
            f = 1.0
        out.append(round(f, 3))
    return out


def level_volume(scenes: list[dict[str, Any]], work_dir: Path, target_db: float = -19.0) -> None:
    """Every scene's voice gets the same average loudness (ffmpeg volumedetect + one gain step, with a soft limiter), so no line is louder or thinner than another."""
    for i, s in enumerate(scenes):
        try:
            src = Path(s["audio_path"])
            r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(src), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True)
            m = re.search(r"mean_volume: (-?[\d.]+) dB", r.stderr)
            if not m:
                continue
            gain = max(-12.0, min(18.0, target_db - float(m.group(1))))
            if abs(gain) < 0.8:
                continue
            dst = work_dir / f"scene_{i:02d}.lvl.wav"
            q = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-af", f"highpass=f=60,volume={gain:.2f}dB,alimiter=limit=0.95", "-ar", "48000", "-ac", "1", str(dst)], capture_output=True, text=True)
            if q.returncode == 0 and dst.is_file() and dst.stat().st_size > 1000:
                s["audio_path"] = str(dst)
        except Exception as e:  # noqa: BLE001
            print(f"      Level skipped for scene {i + 1} ({type(e).__name__})")


def narrate(*, scenes: list[dict[str, Any]], voice: str, work_dir: Path, rate: str, api_key: str, story: bool = False, story_voice: str | None = None, story_rate: str | None = None,
            speed: float | None = None, pause_cap: float = pace.PAUSE_CAP, character_voices: bool = False, target_wps: float | None = None,
            direction: str | None = None, check: Callable[[Path, str], str | None] | None = None, even_hi: float | None = None, edge_pitch: str = "+0Hz",
            gemini_voice: str | None = None, notes: bool = True) -> str:
    """Fills every scene with audio_path, duration_seconds and words. Returns the engine used ("gemini" or "edge").
    ONE voice, ONE model and ONE delivery identity for the whole video (see IDENTITY); if Gemini fails half-way the WHOLE video is redone with the edge voice, never mixed.
    After the clips exist every scene is eased to the same speaking speed (`even_pace`) and the same loudness (`level_volume`).
    `speed` = how much faster the Gemini voice is played after the pauses are squeezed (None: 1.10, story 1.06; 1.0 = off)."""
    work_dir.mkdir(parents=True, exist_ok=True)
    speed = (1.06 if story else 1.10) if speed is None else max(1.0, float(speed))
    wps = float(target_wps) if target_wps else TARGET_WPS["story" if story else "short"]
    for s in scenes:  # captions and voice must use the same, cleaned text
        s["narration"] = clean_for_speech(s["narration"]) or s["narration"]
    lock = _ACTIVE_LOCK
    lock.clear()
    chosen = (story_voice or os.environ.get("GEMINI_STORY_VOICE", "Charon")) if story else os.environ.get("GEMINI_TTS_VOICE", "Puck")
    chosen = gemini_voice or chosen
    try:
        for i, s in enumerate(scenes):
            raw = work_dir / f"scene_{i:02d}.raw.wav"
            final = work_dir / f"scene_{i:02d}.wav"
            # the delivery note is part of the DIRECTOR'S NOTES block (never spoken); the transcript is only the voiceover
            base = direction or (STORY_STYLE.format(mood=MOOD_STYLE.get(s.get("mood", "calm"), MOOD_STYLE["calm"])) if story else STYLE)
            style = IDENTITY + " " + base + ("" if direction else " " + voiceover.delivery_note(s)) + (_voice_note(s) if character_voices else "")
            d = _gemini(s["narration"], raw, api_key, style=style, voice=chosen, **({"check": check} if check else {}), **({} if notes else {"notes": False}))
            try:
                d, words = _natural(raw, final, s, speed=speed, pause_cap=pause_cap)
                s.update(audio_path=str(final), duration_seconds=d, words=words)
            except Exception as e:  # noqa: BLE001  the pace step must never stop a Short: the clip stays as the voice made it
                print(f"      Natural pace skipped for scene {i + 1} ({type(e).__name__}: {str(e)[:100]})")
                s.update(audio_path=str(raw), duration_seconds=d, words=_words(s["narration"], d))
        factors = even_pace(scenes, work_dir, wps, **({"hi": even_hi} if even_hi else {}))
        level_volume(scenes, work_dir)
        print(f"      Voice: Gemini TTS ({lock.get('model', '?')}, voice {chosen}{', storyteller' if story else ''}, natural pace x{speed:.2f}, even-pace {min(factors):.2f}-{max(factors):.2f}, one voice for all {len(scenes)} scenes"
              + (f", {lock['bare']} line(s) without delivery notes" if lock.get("bare") else "") + ")")
        return "gemini"
    except Exception as e:  # noqa: BLE001
        print(f"      Gemini voice failed ({type(e).__name__}); using edge-tts for the WHOLE video so the voice never changes")
    voice_generator.generate_all_scene_audio(scenes=scenes, voice=voice, work_dir=work_dir, rate=(story_rate or rate) if story else rate,
                                             **({"pitch": edge_pitch} if edge_pitch != "+0Hz" else {}))
    for i, s in enumerate(scenes):  # edge-tts has its own speed (`rate`); here only the long pauses are squeezed and the edges trimmed
        final = work_dir / f"scene_{i:02d}.wav"
        try:
            d, words = _natural(Path(s["audio_path"]), final, s, speed=1.0, pause_cap=pause_cap, edge_words=s.get("words"))
            s.update(audio_path=str(final), duration_seconds=d, words=words)
        except Exception as e:  # noqa: BLE001
            print(f"      Natural pace skipped for scene {i + 1} ({type(e).__name__}: {str(e)[:100]})")
    even_pace(scenes, work_dir, wps, **({"hi": even_hi} if even_hi else {}))
    level_volume(scenes, work_dir)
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
