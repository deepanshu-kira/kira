"""Length control: a YouTube Short must be 60 seconds or less. Pure functions, no network."""

from __future__ import annotations

from typing import Any

WORDS_PER_SECOND = 2.5
TAIL_PAD_SECONDS = 0.35  # same pad scene_renderer adds after each scene
MAX_SECONDS = 58.0  # leave 2 s of safety under the 60 s limit


def estimate_seconds(scenes: list[dict[str, Any]]) -> float:
    return sum(len(str(s.get("narration", "")).split()) / WORDS_PER_SECOND + TAIL_PAD_SECONDS for s in scenes)


def total_seconds(scenes: list[dict[str, Any]]) -> float:
    return sum(float(s.get("duration_seconds") or 0) + TAIL_PAD_SECONDS for s in scenes)


def trim_to_fit(scenes: list[dict[str, Any]], limit: float = MAX_SECONDS) -> tuple[list[dict[str, Any]], int, float]:
    """Using the REAL spoken durations: drops the longest optional `text_point` scenes (never the first or last) until it fits.
    Returns (scenes, dropped_count, final_seconds). If it still does not fit, the caller is told by the final number."""
    kept = list(scenes)
    dropped = 0
    while total_seconds(kept) > limit:
        middle = [i for i in range(1, len(kept) - 1) if kept[i].get("type") == "text_point"]
        if not middle:
            break
        kept.pop(max(middle, key=lambda i: float(kept[i].get("duration_seconds") or 0)))
        dropped += 1
    return kept, dropped, total_seconds(kept)


# ------------------------------------------------------------------ story Shorts
STORY_TAIL_PAD = 0.12  # same as scene_renderer.STORY_TAIL_PAD
STORY_END_EXTRA = 1.6  # the last scene holds this much longer so the end card can be read
MAX_SPEEDUP = 1.12  # a storyteller can go a little faster, not much


def story_total(scenes: list[dict[str, Any]]) -> float:
    return sum(float(s.get("duration_seconds") or 0) + STORY_TAIL_PAD for s in scenes) + (STORY_END_EXTRA if scenes else 0.0)


def plan_story_fit(scenes: list[dict[str, Any]], limit: float = MAX_SECONDS) -> tuple[list[dict[str, Any]], float, int]:
    """Real voice durations -> (scenes kept, speed factor, dropped count). Order: speed up a little (up to 1.12x), else drop at most two
    low-importance middle scenes, then speed up again. The story itself is never cut apart: first and last scenes always stay."""
    kept = list(scenes)
    dropped = 0
    factor = 1.0
    for _ in range(3):
        total = story_total(kept)
        if total <= limit:
            break
        need = (total - STORY_END_EXTRA - STORY_TAIL_PAD * len(kept)) / max(1.0, limit - STORY_END_EXTRA - STORY_TAIL_PAD * len(kept))
        if need <= MAX_SPEEDUP:
            factor = max(factor, need)
            break
        cand = [i for i in range(1, len(kept) - 1) if kept[i].get("importance", 2) <= 1]
        if dropped >= 2 or not cand:
            factor = MAX_SPEEDUP
            break
        kept.pop(max(cand, key=lambda i: float(kept[i].get("duration_seconds") or 0)))
        dropped += 1
    return kept, round(factor, 3), dropped
