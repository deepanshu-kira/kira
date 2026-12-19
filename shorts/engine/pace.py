"""Natural pace for the voice: shorter pauses, a little more speed, and word timings that follow the REAL speech.

Why this exists: a generative voice (Gemini TTS) tends to leave 0.5 to 1.2 s of silence at every comma and full stop, and an "expressive"
voice speaks slowly. Read aloud like that, a Short sounds sleepy and robotic. A real creator breathes quickly between sentences and keeps moving.
This module fixes it AFTER the voice is made, so it works for every voice engine and never changes the words:

  silences(path)            where the clip is silent (ffmpeg silencedetect)
  naturalize(src, dst)      squeezes every long pause to a short natural breath, trims the clip edges, optionally speeds the voice up a
                            little (pitch is kept); returns a `Remap` that converts old times to new times (edge-tts gives real word times)
  speech_regions(path)      the stretches where somebody is actually speaking
  align_words(text, regions) captions/beat timings: words are laid over the real speech stretches (breaks snap to punctuation), not guessed

Needs ffmpeg and ffprobe (already required by the rest of the pipeline). The squeeze rule and the time map are pure functions and are unit-tested.
"""
from __future__ import annotations

import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

NOISE_DB = -38  # below this level the clip counts as silent
MIN_SILENCE = 0.06  # shorter gaps are part of the speech (consonants, tiny breaths)
PAUSE_SOFT = 0.14  # a pause this short is a natural breath: kept exactly
PAUSE_CAP = 0.30  # no pause inside a line is ever longer than this after the squeeze
SQUEEZE = 0.35  # how much of the part above PAUSE_SOFT survives (a long pause stays a little longer than a short one)
LEAD_KEEP = 0.06  # silence kept before the first word
TAIL_KEEP = {"none": 0.04, "short": 0.12, "long": 0.28}  # silence kept after the last word, by the line's `pause_after`
MAX_SPEED = 1.35  # one atempo pass; far above anything sensible


def probe_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def silences(path: Path, duration: float | None = None, noise_db: int = NOISE_DB, min_len: float = MIN_SILENCE) -> list[tuple[float, float]]:
    """[(start, end)] of every silent stretch, in seconds, in order. A silence that runs to the end of the file ends at the file's duration."""
    duration = duration if duration is not None else probe_duration(path)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", f"silencedetect=noise={noise_db}dB:d={min_len}", "-f", "null", "-"], capture_output=True, text=True)
    out: list[tuple[float, float]] = []
    start: float | None = None
    for kind, value in re.findall(r"silence_(start|end): (-?[\d.]+)", r.stderr):
        v = max(0.0, float(value))
        if kind == "start":
            start = v
        elif start is not None:
            out.append((start, min(v, duration)))
            start = None
        elif not out:  # an "end" with no start: the file begins in silence
            out.append((0.0, min(v, duration)))
    if start is not None and start < duration:
        out.append((start, duration))
    return [(a, b) for a, b in out if b - a > 1e-3]


def squeeze(length: float, soft: float = PAUSE_SOFT, cap: float = PAUSE_CAP) -> float:
    """The new length of an internal pause: short breaths stay, long pauses are pulled down hard but a longer one stays a hair longer."""
    if length <= soft:
        return length
    return min(cap, soft + (length - soft) * SQUEEZE)


@dataclass
class Remap:
    """Old time -> new time after `naturalize`. `regions` = (old_start, old_end, new_start, new_len) covering the whole old clip."""
    regions: list[tuple[float, float, float, float]] = field(default_factory=list)
    speed: float = 1.0
    old_duration: float = 0.0

    def map(self, t: float) -> float:
        if not self.regions:
            return max(0.0, t) / self.speed
        t = max(0.0, t)
        for a, b, ns, nl in self.regions:
            if t <= b or (a, b, ns, nl) == self.regions[-1]:
                span = max(1e-9, b - a)
                inside = min(max(t - a, 0.0), span)
                return (ns + nl * inside / span) / self.speed
        return 0.0

    @property
    def new_duration(self) -> float:
        if not self.regions:
            return self.old_duration / self.speed
        a, b, ns, nl = self.regions[-1]
        return (ns + nl) / self.speed


def plan(duration: float, sil: list[tuple[float, float]], *, pause_cap: float = PAUSE_CAP, pause_soft: float = PAUSE_SOFT, lead_keep: float = LEAD_KEEP,
         tail_keep: float = TAIL_KEEP["short"]) -> list[dict[str, Any]]:
    """Splits the clip into speech and silence pieces and decides how much of each silence survives.
    -> [{kind: speech|silence, a, b, keep_a, keep_b}]: the kept part of the piece is [keep_a, keep_b] (old times). Pure, no ffmpeg."""
    pieces: list[dict[str, Any]] = []
    pos = 0.0
    sil = [(max(0.0, a), min(duration, b)) for a, b in sil if b > a]
    for i, (a, b) in enumerate(sil):
        if a > pos + 1e-3:
            pieces.append({"kind": "speech", "a": pos, "b": a, "keep_a": pos, "keep_b": a})
        length = b - a
        if i == 0 and a <= 0.03 and b < duration - 0.03:  # silence before the first word: keep only the part right in front of it
            keep = min(length, lead_keep)
            pieces.append({"kind": "silence", "a": a, "b": b, "keep_a": b - keep, "keep_b": b})
        elif b >= duration - 0.03 and a > 0.03:  # silence after the last word: keep only the part right behind it
            keep = min(length, tail_keep)
            pieces.append({"kind": "silence", "a": a, "b": b, "keep_a": a, "keep_b": a + keep})
        else:
            keep = squeeze(length, pause_soft, pause_cap)
            pieces.append({"kind": "silence", "a": a, "b": b, "keep_a": a, "keep_b": a + keep})
        pos = b
    if duration > pos + 1e-3:
        pieces.append({"kind": "speech", "a": pos, "b": duration, "keep_a": pos, "keep_b": duration})
    return pieces


def _remap_from(pieces: list[dict[str, Any]], speed: float, duration: float) -> Remap:
    regions, new_start = [], 0.0
    for p in pieces:
        nl = p["keep_b"] - p["keep_a"]
        regions.append((p["a"], p["b"], new_start, nl))
        new_start += nl
    return Remap(regions=regions, speed=speed, old_duration=duration)


def naturalize(src: Path, dst: Path, *, speed: float = 1.0, pause_cap: float = PAUSE_CAP, pause_soft: float = PAUSE_SOFT, lead_keep: float = LEAD_KEEP,
               tail_keep: float = TAIL_KEEP["short"], noise_db: int = NOISE_DB) -> Remap:
    """Writes `dst` (48 kHz mono WAV): the same speech with long pauses squeezed, the edges trimmed and the voice sped up by `speed` (pitch kept).
    Returns the `Remap` for word times measured on `src`. A clip that is all silence is only converted."""
    speed = max(1.0, min(float(speed or 1.0), MAX_SPEED))
    duration = probe_duration(src)
    sil = silences(src, duration, noise_db)
    if len(sil) == 1 and sil[0][0] <= 0.03 and sil[0][1] >= duration - 0.03:  # the whole file is silent: leave it alone
        sil = []
    pieces = plan(duration, sil, pause_cap=pause_cap, pause_soft=pause_soft, lead_keep=lead_keep, tail_keep=tail_keep)
    kept = [p for p in pieces if p["keep_b"] - p["keep_a"] > 1e-3] or [{"keep_a": 0.0, "keep_b": duration}]
    chain = ";".join(f"[0:a]atrim=start={p['keep_a']:.4f}:end={p['keep_b']:.4f},asetpts=PTS-STARTPTS[p{i}]" for i, p in enumerate(kept))
    join = "".join(f"[p{i}]" for i in range(len(kept))) + f"concat=n={len(kept)}:v=0:a=1"
    fc = f"{chain};{join}" + (f",atempo={speed:.4f}" if speed > 1.001 else "") + "[out]"
    r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-filter_complex", fc, "-map", "[out]", "-ar", "48000", "-ac", "1", str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"natural pace failed: {r.stderr[-300:]}")
    return _remap_from(pieces, speed, duration)


def speech_regions(path: Path, *, min_gap: float = 0.10, noise_db: int = NOISE_DB, duration: float | None = None) -> list[tuple[float, float]]:
    """[(start, end)] of the stretches where somebody speaks. Gaps shorter than `min_gap` do not split a stretch (they are inside a phrase)."""
    duration = duration if duration is not None else probe_duration(path)
    sil = [(a, b) for a, b in silences(path, duration, noise_db) if b - a >= min_gap]
    out, pos = [], 0.0
    for a, b in sil:
        if a - pos > 0.04:
            out.append((pos, a))
        pos = max(pos, b)
    if duration - pos > 0.04:
        out.append((pos, duration))
    return out


# --- word timings ---------------------------------------------------------------------------------------------------------------------------
_MATRA = re.compile(r"[\u093e-\u094d\u0951-\u0957\u0962\u0963\u200c\u200d\s,;:.!?\u0964\u2026\u2014\"'()\u2018\u2019\u201c\u201d-]")
_BREAKS = tuple(",;:.!?\u0964\u2026\u2014")


def _weight(word: str) -> float:
    """Rough speaking time of a word: its letters (matras take no time). No pause is added here: the real pauses are in the audio."""
    return max(1.5, len(_MATRA.sub("", word)) + 1.0)


def _spread(words: list[str], a: float, b: float) -> list[dict[str, Any]]:
    total = sum(_weight(w) for w in words) or 1.0
    t, out = a, []
    for w in words:
        d = (b - a) * _weight(w) / total
        out.append({"text": w, "start": round(t, 3), "end": round(t + d, 3)})
        t += d
    return out


def align_words(text: str, regions: list[tuple[float, float]], *, fallback_span: tuple[float, float] | None = None) -> list[dict[str, Any]]:
    """Lays the words of `text` over the real speech stretches. Words are shared by letters; where a pause splits the speech, the split is moved to the
    nearest punctuation mark (within 3 words) because that is where a speaker really pauses. Returns [{text, start, end}]; [] when there is nothing to align to."""
    ws = str(text or "").split()
    regions = [(a, b) for a, b in regions if b - a > 0.02]
    if not ws:
        return []
    if not regions:
        return _spread(ws, *fallback_span) if fallback_span else []
    if len(regions) == 1 or len(ws) < len(regions):
        return _spread(ws, regions[0][0], regions[-1][1]) if len(regions) > 1 else _spread(ws, *regions[0])
    total_speech = sum(b - a for a, b in regions)
    cuts, before = [], 0.0
    for a, b in regions[:-1]:
        before += b - a
        ideal = round(before / total_speech * len(ws))
        window = [j for j in range(max(1, ideal - 3), min(len(ws) - 1, ideal + 3) + 1) if ws[j - 1].endswith(_BREAKS)]
        cuts.append(min(window, key=lambda j: abs(j - ideal)) if window else ideal)
    fixed: list[int] = []
    for k, c in enumerate(cuts):  # strictly increasing, every stretch gets at least one word and the last one too
        lo = (fixed[-1] if fixed else 0) + 1
        hi = len(ws) - (len(cuts) - k)
        fixed.append(max(lo, min(c, hi)))
    bounds = [0, *fixed, len(ws)]
    out: list[dict[str, Any]] = []
    for (a, b), i0, i1 in zip(regions, bounds, bounds[1:]):
        out.extend(_spread(ws[i0:i1], a, b))
    return out
