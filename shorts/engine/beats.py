"""Times each on-screen beat to the spoken word it belongs to."""
from __future__ import annotations

from difflib import SequenceMatcher
from typing import Any

MIN_GAP = 0.9  # seconds between two beats: each needs time to be read


def _norm(word: str) -> str:
    return word.strip(" .,!?;:\"'()-\u0964\u2026").lower()


def _find(cue: str, words: list[dict[str, Any]], after: float) -> float | None:
    """Start time of the spoken word the cue means: exact match first, then a near match (the writer mistyped, or the voice
    text was cleaned), preferring words after the previous beat. None when nothing is close."""
    c = _norm(cue)
    if not c:
        return None
    exact = [w["start"] for w in words if _norm(w["text"]) == c]
    if exact:
        later = [t for t in exact if t >= after]
        return (later or exact)[0]
    best, best_t = 0.0, None
    for w in words:
        n = _norm(w["text"])
        if not n:
            continue
        r = SequenceMatcher(None, c, n).ratio()
        if (n.startswith(c) or c.startswith(n)) and min(len(n), len(c)) >= 3:
            r = max(r, 0.85)
        if w["start"] < after:
            r -= 0.05
        if r > best:
            best, best_t = r, w["start"]
    return best_t if best >= 0.66 else None


def time_beats(scene: dict[str, Any]) -> list[dict[str, Any]]:
    """Adds `at` (seconds). A cue not found even approximately falls back to an even spread. Beats never land closer than MIN_GAP or
    in the last half second of the scene, and always stay in order."""
    beats = list(scene.get("beats") or [])
    if not beats and scene.get("type") == "text_point" and (scene.get("visual") or {}).get("text"):
        beats = [{"text": scene["visual"]["text"], "cue": "", "icon": "star"}]
    words = scene.get("words") or []
    duration = float(scene.get("duration_seconds") or 0)
    out: list[dict[str, Any]] = []
    for i, beat in enumerate(beats):
        cue = (str(beat.get("cue", "")).split() or [""])[0]
        hit = _find(cue, words, 0.0)
        at = hit if hit is not None else duration * i / len(beats)
        out.append({**beat, "at": at})
    out.sort(key=lambda b: b["at"])
    last_ok = max(0.0, duration - 0.5)
    prev = None
    for b in out:
        if prev is not None and b["at"] < prev + MIN_GAP:
            b["at"] = prev + MIN_GAP
        b["at"] = round(min(b["at"], last_ok) if duration else b["at"], 2)
        prev = b["at"]
    return out
