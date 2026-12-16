"""Day-wise plan: which theme / topic pools / format today's Short follows (weekday in IST)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

IST = timezone(timedelta(hours=5, minutes=30))
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def ist_now() -> datetime:
    return datetime.now(IST)


def ist_day_key(now: datetime | None = None) -> str:
    return (now or ist_now()).astimezone(IST).strftime("%Y-%m-%d")


def day_name(now: datetime | None = None) -> str:
    return DAYS[(now or ist_now()).astimezone(IST).weekday()]


def load_plan(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if k in DAYS}


def trending_plan(path: Path) -> dict[str, Any]:
    """The plan entry for an on-demand trending Short (key "trending" in weekly_plan.json). Always usable: falls back to a built-in default."""
    default = {"theme": "Trending Now", "pools": ["What superhero fans are talking about right now"], "format_hint": "the hottest superhero topic of the moment",
               "scene_mix": ["title_card", "stat_card", "text_point", "outro_card"], "trend_focus": True}
    try:
        entry = json.loads(path.read_text(encoding="utf-8")).get("trending") if path.is_file() else None
    except (OSError, ValueError):
        entry = None
    return {**default, **entry, "trend_focus": True, "day": "trending"} if isinstance(entry, dict) else {**default, "day": "trending"}


def todays_plan(plan: dict[str, Any], *, now: datetime | None = None, override_day: str | None = None) -> dict[str, Any] | None:
    """Plan entry for today (or `override_day` such as 'thu'); None when the plan file has no entry for it."""
    key = (override_day or day_name(now)).lower()[:3]
    if key not in DAYS:
        raise ValueError(f"Unknown day {override_day!r}. Use one of {', '.join(DAYS)}")
    entry = plan.get(key)
    return {**entry, "day": key} if entry else None
