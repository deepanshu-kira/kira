"""Length control: a YouTube Short must be 60 seconds or less. Pure functions, no network."""

from __future__ import annotations

from typing import Any

WORDS_PER_SECOND = 2.5
TAIL_PAD_SECONDS = 0.15  # same pad scene_renderer adds after each scene (the voice files already keep their own short breath: engine/pace.py)
MAX_SECONDS = 58.0  # leave 2 s of safety under the 60 s limit
HARD_CAP_SECONDS = 59.0  # no setting can push a Short past this


class LengthError(RuntimeError):
    """The video could not be made to fit the Short length. It is never uploaded."""


def story_limit(configured: float | None) -> float:
    """The length limit for a story Short: the configured value, but never above the hard cap."""
    try:
        value = float(configured) if configured is not None else MAX_SECONDS
    except (TypeError, ValueError):
        value = MAX_SECONDS
    return max(20.0, min(value, HARD_CAP_SECONDS))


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


def voice_seconds(scenes: list[dict[str, Any]]) -> float:
    """Only the spoken audio (no pads, no end-card hold)."""
    return sum(float(s.get("duration_seconds") or 0) for s in scenes)


def word_count(scenes: list[dict[str, Any]]) -> int:
    return sum(len(str(s.get("narration", "")).split()) for s in scenes)


def words_for_limit(scenes: list[dict[str, Any]], limit: float, margin: float = 1.0) -> int:
    """From the REAL measured voice: how many words of this speaking speed fit under `limit` seconds (minus `margin`), pads and end hold included."""
    words, spoken = word_count(scenes), voice_seconds(scenes)
    if words <= 0 or spoken <= 0:
        return 0
    fixed = STORY_END_EXTRA + STORY_TAIL_PAD * len(scenes)
    return max(20, int((limit - margin - fixed) / (spoken / words)))


def drop_to_fit(scenes: list[dict[str, Any]], limit: float, max_drop: int = 3) -> tuple[list[dict[str, Any]], float, int]:
    """Last resort: speed the voice up (at most MAX_SPEEDUP); if that is not enough, drop the least important MIDDLE scenes one by one
    (never the first or the last). Returns (scenes, speed factor, dropped). The caller checks fitted_total() against the limit."""
    kept, dropped = list(scenes), 0
    while True:
        room = limit - STORY_END_EXTRA - STORY_TAIL_PAD * len(kept)
        need = voice_seconds(kept) / room if room > 1 else 99.0
        if need <= MAX_SPEEDUP:
            return kept, round(max(1.0, need), 3), dropped
        middle = list(range(1, len(kept) - 1))
        if dropped >= max_drop or not middle:
            return kept, MAX_SPEEDUP, dropped
        kept.pop(min(middle, key=lambda i: (int(kept[i].get("importance", 2)), -float(kept[i].get("duration_seconds") or 0))))
        dropped += 1


def fitted_total(scenes: list[dict[str, Any]], factor: float) -> float:
    """Length after the voice is sped up by `factor` (the end-card hold and pads do not speed up)."""
    return sum(float(s.get("duration_seconds") or 0) / max(factor, 1.0) + STORY_TAIL_PAD for s in scenes) + (STORY_END_EXTRA if scenes else 0.0)
