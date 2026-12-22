"""The queue of Shorts made in advance (output/ready/<planned day>/).

Each folder holds one finished Short: meta.json (everything needed to upload it), final.mp4, thumb.png and the script pack.
The GitHub workflow saves and restores output/ready between runs (actions/cache), so Shorts made today are still there tomorrow.

Rules (all plain code, no network):
  * a scheduled upload posts the queued Short planned for today, else the oldest one; Part 2 of a story never goes before its Part 1;
  * "make a Short now" never touches the queue: it always makes a new one;
  * a queued Short is only removed after it was uploaded.
"""

from __future__ import annotations

import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

DEFAULT_AHEAD = 2  # how many finished Shorts to keep waiting
MAX_AHEAD = 7


def _next_day(day_key: str, n: int = 1) -> str:
    return (date.fromisoformat(day_key) + timedelta(days=n)).isoformat()


def migrate(root: Path) -> None:
    """The first version kept ONE prepared Short directly in output/ready/. Moves it into its own day folder."""
    old = root / "meta.json"
    if not old.is_file():
        return
    try:
        day = str(json.loads(old.read_text(encoding="utf-8")).get("day_key") or "")
        date.fromisoformat(day)
    except (OSError, ValueError):
        return
    dest = root / day
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("meta.json", "final.mp4", "thumb.png", "script_pack"):
        src = root / name
        if src.exists() and not (dest / name).exists():
            shutil.move(str(src), str(dest / name))


def items(root: Path) -> list[dict[str, Any]]:
    """Every finished Short waiting, oldest planned day first. File names inside are turned into real paths."""
    if not root.is_dir():
        return []
    migrate(root)
    out: list[dict[str, Any]] = []
    for d in sorted(p for p in root.iterdir() if p.is_dir()):
        meta = d / "meta.json"
        try:
            pkg = json.loads(meta.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        mp4 = d / "final.mp4"
        if not isinstance(pkg, dict) or not mp4.is_file():
            continue
        thumb = d / "thumb.png"
        pkg["final_mp4"] = str(mp4)
        pkg["thumbnail_path"] = str(thumb) if thumb.is_file() else None
        pkg["script_pack"] = {n: str(d / "script_pack" / Path(str(p)).name) for n, p in (pkg.get("script_pack") or {}).items() if (d / "script_pack" / Path(str(p)).name).exists()}
        pkg["_dir"] = str(d)
        pkg.setdefault("day_key", d.name)
        out.append(pkg)
    return sorted(out, key=lambda p: (p["day_key"], int((p.get("story") or {}).get("part", 1))))


def save(root: Path, day_key: str, pkg: dict[str, Any], *, copy_pack, keep_both: bool = False) -> Path:
    """Stores a finished Short for `day_key` (copies the video, thumbnail and script pack next to its meta.json). Returns the folder."""
    dest = root / day_key
    n = 2
    while keep_both and dest.exists():
        dest = root / f"{day_key}_{n}"
        n += 1
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    keep = dict(pkg)
    keep["day_key"] = day_key
    shutil.copy(pkg["final_mp4"], dest / "final.mp4")
    thumb = pkg.get("thumbnail_path")
    if thumb and Path(thumb).is_file():
        shutil.copy(thumb, dest / "thumb.png")
    keep["script_pack"] = copy_pack(pkg.get("script_pack") or {}, dest / "script_pack")
    keep["final_mp4"] = "final.mp4"
    keep["thumbnail_path"] = "thumb.png" if (dest / "thumb.png").is_file() else None
    (dest / "meta.json").write_text(json.dumps(keep, default=str, ensure_ascii=False), encoding="utf-8")
    return dest


def remove(pkg: dict[str, Any]) -> None:
    d = pkg.get("_dir")
    if d:
        shutil.rmtree(d, ignore_errors=True)


def _story(pkg: dict[str, Any]) -> dict[str, Any]:
    return pkg.get("story") or {}


def pick(queue: list[dict[str, Any]], today: str) -> dict[str, Any] | None:
    """The Short to upload now: the one planned for today, else the oldest. A later part of a story waits until its earlier part is gone."""
    def blocked(p: dict[str, Any]) -> bool:
        s = _story(p)
        return bool(s) and any(_story(o).get("series_id") == s.get("series_id") and int(_story(o).get("part", 1)) < int(s.get("part", 1)) for o in queue if o is not p)

    ok = [p for p in queue if not blocked(p)]
    if not ok:
        return None
    exact = [p for p in ok if p["day_key"] == today]
    return (exact or ok)[0]


def next_slot(queue: list[dict[str, Any]], *, today: str, posted_today: int, ahead: int, per_day: int = 1) -> str | None:
    """The day to prepare the next Short for, or None when `ahead` Shorts are already waiting.
    First day = today (if today's Short is not posted yet) else tomorrow; days that already have a queued Short are skipped."""
    ahead = max(1, min(MAX_AHEAD, int(ahead)))
    if len(queue) >= ahead:
        return None
    taken = [p["day_key"] for p in queue]
    day = today
    while taken.count(day) + (int(posted_today) if day == today else 0) >= per_day:
        day = _next_day(day)
    return day


def summary(queue: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The small, safe view of the queue that KIRA shows on the dashboard (no paths)."""
    out = []
    for p in queue:
        st = _story(p)
        out.append({
            "day": p.get("day_key", ""), "theme": str(p.get("theme", ""))[:80], "title": str((p.get("script") or {}).get("title", ""))[:200],
            "topic": str((p.get("topic_data") or {}).get("topic", ""))[:200], "seconds": round(float(p.get("total") or 0), 1),
            "quality": p.get("score"), "part": st.get("part"), "parts_total": st.get("parts_total"), "idea_id": p.get("idea_id"),
        })
    return out
