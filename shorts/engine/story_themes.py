"""Indian story themes: the catalog (config/story_themes.json), how a day's plan entry becomes a story plan, and idea detection.

A plan entry is a *story* entry when it has `story_theme` (one key) or `story_themes` (a list that rotates by ISO week).
Everything else in weekly_plan.json keeps working exactly as before.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

CATALOG_PATH = Path(__file__).resolve().parent.parent / "config" / "story_themes.json"
STORY_NICHE = "kathasagar"

_TWO_PARTS = re.compile(r"(?:\b(?:part|bhaag|bhag)\s*[12]\b|\b(?:2|two)\s*(?:part|parts|bhaag|bhag)\b|\bdo\s+(?:part|bhaag|bhag)\b|भाग\s*[१२12]|दो\s*भाग|\bpart\s*1\s*(?:and|aur|&|\+)\s*(?:part\s*)?2\b)", re.I)
_ONE_PART = re.compile(r"(?:\bsingle\s+part\b|\bone\s+part\b|\bek\s+hi\s+(?:part|bhaag|bhag)\b|\b1\s*part\b|एक\s*ही\s*भाग)", re.I)
_STORY_WORD = re.compile(r"(?:^|\b)(?:kahani|katha|story|kathaa)\s*[:\-]", re.I)


def load_catalog(path: Path | None = None) -> dict[str, dict[str, Any]]:
    p = path or CATALOG_PATH
    if not p.is_file():
        return {}
    data = json.loads(p.read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if isinstance(v, dict) and v.get("theme")}


def is_story_entry(entry: dict[str, Any] | None) -> bool:
    return bool(entry) and (entry.get("mode") == "story" or "story_theme" in entry or "story_themes" in entry)


def _week_index(now: datetime | None) -> int:
    from .planner import ist_now

    return (now or ist_now()).isocalendar()[1]


def build_plan_entry(key: str, catalog: dict[str, dict[str, Any]], *, day: str = "", max_parts: int = 2) -> dict[str, Any]:
    """The plan entry the pipeline works with for a story theme."""
    if key not in catalog:
        raise KeyError(f"Unknown story theme `{key}`. Known: {', '.join(sorted(catalog))}")
    t = catalog[key]
    parts = t.get("parts", "auto")
    return {**t, "mode": "story", "niche": STORY_NICHE, "story_theme": key, "day": day or "story",
            "max_parts": 1 if parts == 1 else max(1, min(int(max_parts), 2)), "force_parts": 2 if parts == 2 else None}


def resolve_entry(entry: dict[str, Any] | None, catalog: dict[str, dict[str, Any]], *, now: datetime | None = None, max_parts: int = 2) -> dict[str, Any] | None:
    """Turns a weekly-plan entry into a full story plan entry, or returns it unchanged when it is not a story entry."""
    if not entry or not is_story_entry(entry):
        return entry
    keys = [entry["story_theme"]] if entry.get("story_theme") else [k for k in entry.get("story_themes", []) if k in catalog]
    keys = [k for k in keys if k in catalog]
    if not keys:
        raise KeyError(f"story plan entry has no known theme: {entry}")
    key = keys[_week_index(now) % len(keys)]
    return build_plan_entry(key, catalog, day=entry.get("day", ""), max_parts=max_parts)


def detect(idea: str, catalog: dict[str, dict[str, Any]]) -> str | None:
    """Which story theme does the owner's idea belong to? None when it is not clearly a story idea (then it stays a normal Short)."""
    text = f" {idea.lower()} "
    explicit = bool(_STORY_WORD.search(idea.strip()[:20]))
    best, best_hits = None, 0
    for key, t in catalog.items():
        hits = sum(1 for kw in t.get("keywords", []) if kw.lower() in text)
        if hits > best_hits:
            best, best_hits = key, hits
    if best_hits >= 1 and (explicit or best_hits >= 2 or _TWO_PARTS.search(idea) or any(w in text for w in (" katha", " kahani", "कथा", "कहानी", " story", " leela", " leela "))):
        return best
    return None


def parts_hint(idea: str) -> int | None:
    """2 when the owner asks for Part 1 and Part 2, 1 when they want a single part, else None (the story decides)."""
    if _ONE_PART.search(idea or ""):
        return 1
    if _TWO_PARTS.search(idea or ""):
        return 2
    return None
