"""ONE-TAKE narration for the ScaleAra reels.

Why: when every scene's line is spoken in a separate call, each line starts with a fresh "announcer" intonation and ends with a falling tone, with a pause
between them. That is what sounds robotic and slow. A person reads the whole script in one go, so here the WHOLE script is spoken in a single Gemini TTS call
(engine/tts.py, the same engine and model lock as the YouTube Shorts) and then cut at the pauses between the lines into the scenes.

Cutting is checked: the N-1 cut points are the pauses that best fit where the line breaks should be (by the length of each line), and the result is rejected
(SplitFailed) when a piece does not fit the speed of its neighbours. The caller then falls back to one call per scene. Every piece then goes through the
same natural-pace steps as the Shorts: long pauses squeezed, edges trimmed, voice sped up with the pitch kept, one speaking speed and one loudness.
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from engine import pace, tts

IDENTITY = tts.IDENTITY
REEL_STYLE = (
    "Speak like a real, friendly young Indian person recording a quick voice note for a friend, in natural everyday Hindi. NOT an announcer, NOT a news reader, "
    "NOT a robot. Read the whole text in ONE flowing take: the sentences run into each other, the voice rises and falls like in a real chat, with a light smile, "
    "small natural emphasis on the important words, and a fresh breath only where a person would breathe. Brisk and lively, quick and clear, never slow, never "
    "drawn out, never dramatic. Do not leave pauses between sentences; a tiny breath is enough. English brand words like WhatsApp are said the Indian way."
)
STORY_REEL_STYLE = (
    "Speak like a warm, friendly Indian storyteller telling a short true-to-life story to a friend, in natural everyday Hindi. NOT an announcer, NOT a robot. "
    "Read the whole text in ONE flowing take: sentences run into each other, with real feeling (worry in the problem, a smile at the happy turn) but always brisk "
    "and conversational, never slow, never drawn out. Do not leave pauses between sentences; a tiny breath is enough."
)


class SplitFailed(RuntimeError):
    """The one-take clip could not be cut into the scenes with confidence."""


def line_weights(lines: list[str]) -> list[float]:
    return [sum(tts._speech_weight(w) for w in ln.split()) or 1.0 for ln in lines]


def choose_cuts(silent: list[tuple[float, float]], expected: list[float], span: float) -> list[tuple[float, float]]:
    """Picks one silence per expected break (in order). A silence scores its length (a real sentence end is a longer pause) minus 0.25 s per second it is away from
    where the break should be by the line lengths. Dynamic programming, so the cuts are always in order."""
    n, m = len(expected), len(silent)
    if n == 0:
        return []
    if m < n:
        raise SplitFailed(f"only {m} pauses for {n} line breaks")
    NEG = -1e9
    best = [[NEG] * m for _ in range(n)]
    back = [[-1] * m for _ in range(n)]
    for i in range(n):
        for j in range(m):
            mid = (silent[j][0] + silent[j][1]) / 2
            sc = (silent[j][1] - silent[j][0]) - 0.25 * abs(mid - expected[i])
            if i == 0:
                best[i][j] = sc
                continue
            for k in range(j):
                if best[i - 1][k] > NEG / 2 and best[i - 1][k] + sc > best[i][j]:
                    best[i][j], back[i][j] = best[i - 1][k] + sc, k
    j = max(range(m), key=lambda x: best[n - 1][x])
    if best[n - 1][j] <= NEG / 2:
        raise SplitFailed("no ordered set of pauses")
    out = []
    for i in range(n - 1, -1, -1):
        out.append(silent[j])
        j = back[i][j]
    return out[::-1]


def split_take(raw: Path, lines: list[str], work: Path, *, dur: float | None = None) -> list[Path]:
    """Cuts the one-take clip into len(lines) wav files at the pauses between the lines."""
    dur = dur if dur is not None else pace.probe_duration(raw)
    w = line_weights(lines)
    if len(lines) == 1:
        return [raw]
    regions = pace.speech_regions(raw, min_gap=0.10, duration=dur)
    if not regions:
        raise SplitFailed("no speech found")
    s0, s1 = regions[0][0], regions[-1][1]
    total, cum, expected = sum(w), 0.0, []
    for x in w[:-1]:
        cum += x
        expected.append(s0 + (s1 - s0) * cum / total)
    silent = [(a, b) for a, b in pace.silences(raw, dur, pace.NOISE_DB, 0.09) if a > s0 + 0.25 and b < s1 - 0.25]
    cuts = choose_cuts(silent, expected, s1 - s0)
    edges = [0.0] + [(a + b) / 2 for a, b in cuts] + [dur]
    # every piece must take about as long as its words need, compared with the others (a wrong cut makes one piece far too long and its neighbour far too short)
    rate = sorted((edges[i + 1] - edges[i]) / w[i] for i in range(len(lines)))
    med = rate[len(rate) // 2]
    for i in range(len(lines)):
        r = (edges[i + 1] - edges[i]) / w[i]
        if not 0.45 * med <= r <= 2.2 * med:
            raise SplitFailed(f"line {i + 1} does not fit its piece ({r / med:.2f}x the usual length)")
    outs = []
    for i in range(len(lines)):
        o = work / f"take_{i:02d}.wav"
        r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw), "-ss", f"{edges[i]:.3f}", "-to", f"{edges[i + 1]:.3f}", "-ar", "48000", "-ac", "1", str(o)],
                           capture_output=True, text=True)
        if r.returncode != 0 or not o.is_file():
            raise SplitFailed("ffmpeg cut failed: " + r.stderr[-200:])
        outs.append(o)
    return outs


def narrate_take(items: list[dict[str, Any]], work: Path, key: str, *, voice_name: str, story: bool, speed: float, pause_cap: float, target_wps: float) -> str:
    """Fills every item with audio_path, duration_seconds and words from ONE spoken take. Raises SplitFailed when the cut is not trustworthy;
    any other exception is a voice-service problem (the caller then uses edge-tts for the whole video)."""
    work.mkdir(parents=True, exist_ok=True)
    for it in items:
        it["narration"] = tts.clean_for_speech(it["narration"]) or it["narration"]
        it["delivery"] = {**(it.get("delivery") or {}), "pause_after": "short" if it.get("last") else "none"}  # a line runs straight into the next one
    lines = [it["narration"] for it in items]
    text = " ".join(lines)
    lock = tts._ACTIVE_LOCK
    lock.clear()
    raw = work / "take.raw.wav"
    style = IDENTITY + " " + (STORY_REEL_STYLE if story else REEL_STYLE)
    dur = tts._gemini(text, raw, key, style=style, voice=voice_name)
    pieces = split_take(raw, lines, work, dur=dur)
    for i, (it, src) in enumerate(zip(items, pieces)):
        final = work / f"scene_{i:02d}.wav"
        d, words = tts._natural(src, final, it, speed=speed, pause_cap=pause_cap)
        it.update(audio_path=str(final), duration_seconds=d, words=words)
    factors = tts.even_pace(items, work, target_wps)
    tts.level_volume(items, work)
    print(f"      Voice: ONE take, Gemini TTS ({lock.get('model', '?')}, voice {voice_name}), natural pace x{speed:.2f}, even-pace {min(factors):.2f}-{max(factors):.2f}, {len(items)} scenes")
    return "gemini-take"
