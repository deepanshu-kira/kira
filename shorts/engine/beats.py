"""Times each on-screen beat to the spoken word it belongs to."""
from __future__ import annotations

from typing import Any


def _norm(word: str) -> str:
    return word.strip(" .,!?;:\"'()-\u0964\u2026").lower()


def time_beats(scene: dict[str, Any]) -> list[dict[str, Any]]:
    """Adds `at` (seconds). A cue not found in the audio falls back to an even spread."""
    beats = list(scene.get("beats") or [])
    if not beats and scene.get("type") == "text_point" and (scene.get("visual") or {}).get("text"):
        beats = [{"text": scene["visual"]["text"], "cue": "", "icon": "star"}]
    words = scene.get("words") or []
    duration = float(scene.get("duration_seconds") or 0)
    out = []
    for i, beat in enumerate(beats):
        cue = (str(beat.get("cue", "")).split() or [""])[0]
        hit = next((w["start"] for w in words if cue and _norm(w["text"]) == _norm(cue)), None)
        out.append({**beat, "at": round(hit if hit is not None else duration * i / len(beats), 2)})
    return sorted(out, key=lambda b: b["at"])
