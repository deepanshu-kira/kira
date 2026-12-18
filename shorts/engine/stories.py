"""Memory for multi-part stories (Part 1 today, Part 2 tomorrow).

data/stories.json holds every series: its story bible (characters, outline), which parts are already posted and when the next one is due.
Character reference pictures live in data/stories/<series_id>/ so Part 2 draws the SAME faces and costumes as Part 1.
The GitHub workflow commits both (see .github/workflows/shorts.yml), the same way it already commits data/state.json.
"""

from __future__ import annotations

import json
import re
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

MAX_OPEN_DAYS = 10  # a series whose next part never got made for this long is dropped so it cannot block new stories forever
KEEP_FINISHED = 12


def load(path: Path) -> dict[str, Any]:
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("series"), list):
                return data
        except (OSError, ValueError):
            pass
    return {"series": []}


def save(path: Path, store: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    store["series"] = store["series"][-KEEP_FINISHED - 3:]
    path.write_text(json.dumps(store, indent=2, ensure_ascii=False), encoding="utf-8")


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40] or "story"


def new_series_id(day_key: str, title: str) -> str:
    return f"{day_key.replace('-', '')}-{slug(title)}"


def next_day(day_key: str) -> str:
    return (date.fromisoformat(day_key) + timedelta(days=1)).isoformat()


def expire_stale(store: dict[str, Any], day_key: str, assets_dir: Path | None = None) -> None:
    for s in store["series"]:
        if s.get("status") == "open" and (date.fromisoformat(day_key) - date.fromisoformat(s.get("started_day", day_key))).days > MAX_OPEN_DAYS:
            s["status"] = "abandoned"
            if assets_dir:
                shutil.rmtree(assets_dir / s["id"], ignore_errors=True)


def due_part(store: dict[str, Any], day_key: str, include_queued: bool = False) -> dict[str, Any] | None:
    """The open series whose next part is due today (or overdue). Oldest first.
    A series whose earlier part is still waiting in the queue (made in advance, not uploaded yet) is skipped, unless the next part is
    being made in advance too (include_queued)."""
    for s in store["series"]:
        if s.get("status") == "open" and s.get("next_part") and s.get("due_day", "9999") <= day_key:
            if not include_queued and any(p.get("privacy") == "queued" for p in s.get("parts_done", [])):
                continue
            return s
    return None


def forget_orphan_queued(store: dict[str, Any], waiting: set[tuple[str, int]]) -> bool:
    """A part recorded as "queued" whose finished video is no longer waiting (the saved queue was lost) is forgotten, so the story can go on
    from the last part that really was uploaded. `waiting` = {(series_id, part)} of the Shorts that ARE in the queue. Returns True if anything changed."""
    changed = False
    for s in list(store["series"]):
        gone = [p for p in s.get("parts_done", []) if p.get("privacy") == "queued" and (s["id"], p["part"]) not in waiting]
        if not gone:
            continue
        changed = True
        s["parts_done"] = [p for p in s["parts_done"] if p not in gone]
        if not s["parts_done"]:
            store["series"].remove(s)
            continue
        last = max(s["parts_done"], key=lambda p: p["part"])
        if last["part"] >= s["parts_total"]:
            s.update(status="done", next_part=None, due_day=None)
        else:
            s.update(status="open", next_part=last["part"] + 1, due_day=next_day(last.get("day") or s.get("started_day")))
    return changed


def open_series(store: dict[str, Any]) -> list[dict[str, Any]]:
    return [s for s in store["series"] if s.get("status") == "open"]


def recap_for(series: dict[str, Any]) -> list[dict[str, Any]]:
    """What the viewer already saw, for the writer of the next part."""
    return [{"part": p["part"], "summary": p.get("summary", ""), "last_line": p.get("last_line", ""), "video_id": p.get("video_id")} for p in series.get("parts_done", [])]


def record_part(store: dict[str, Any], *, series: dict[str, Any] | None, series_id: str, theme_key: str, theme: str, bible: dict[str, Any], part: int,
                video_id: str | None, day_key: str, title: str, summary: str, last_line: str, privacy: str) -> dict[str, Any]:
    """Adds a posted part. Creates the series on Part 1. Returns the series."""
    if series is None:
        series = {"id": series_id, "theme_key": theme_key, "theme": theme, "title": bible.get("title", title), "parts_total": int(bible.get("parts_total", 1)),
                  "started_day": day_key, "bible": bible, "parts_done": [], "status": "open", "next_part": None, "due_day": None}
        store["series"].append(series)
    series["parts_done"] = [p for p in series["parts_done"] if p["part"] != part] + [
        {"part": part, "video_id": video_id, "day": day_key, "title": title, "summary": summary, "last_line": last_line, "privacy": privacy}]
    furthest = max(p["part"] for p in series["parts_done"])  # a later part may already be made (waiting in the queue)
    if furthest >= series["parts_total"]:
        series.update(status="done", next_part=None, due_day=None)
    else:
        series.update(status="open", next_part=furthest + 1, due_day=next_day(day_key))
    return series


def assets_path(assets_dir: Path, series_id: str) -> Path:
    return assets_dir / series_id


def cleanup_finished(store: dict[str, Any], assets_dir: Path) -> None:
    """A finished series no longer needs its reference pictures (keeps the repo small)."""
    for s in store["series"]:
        if s.get("status") in ("done", "abandoned"):
            shutil.rmtree(assets_dir / s["id"], ignore_errors=True)
