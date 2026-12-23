"""Reads and writes the saved JSON files in shorts/data/ so one broken file cannot stop the Shorts.

The usual way they break: the GitHub bot records a Short while another copy of the same file is pushed from a laptop, git leaves
conflict markers (<<<<<<<, =======, >>>>>>>) in the file and it gets committed. Repair: read BOTH sides and keep every record, so the
"already posted" guard does not forget a Short. If the sides cannot be read, the newest good copy in git history is used.
A broken file is never treated as empty (that could post the same Short twice): with nothing to recover from, the run stops.

`python -m engine.safejson FILE...` repairs and checks files (the workflow runs it before it commits them)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

ID_KEYS = ("run_id", "id", "part", "video_id")


class CorruptStateError(RuntimeError):
    pass


def _parse(text: str) -> Any:
    try:
        return json.loads(text)
    except ValueError:
        return None


def _sides(text: str) -> list[str]:
    """The two full versions of a file that holds git conflict markers ([] when it has none)."""
    a: list[str] = []
    b: list[str] = []
    mode, found = "both", False
    for line in text.splitlines():
        if line.startswith("<<<<<<<"):
            mode, found = "a", True
        elif mode == "a" and line.startswith("|||||||"):
            mode = "base"
        elif mode in ("a", "base") and line.startswith("======="):
            mode = "b"
        elif mode == "b" and line.startswith(">>>>>>>"):
            mode = "both"
        else:
            if mode in ("both", "a"):
                a.append(line)
            if mode in ("both", "b"):
                b.append(line)
    return ["\n".join(a), "\n".join(b)] if found else []


def _key(item: Any) -> str:
    if isinstance(item, dict):
        for k in ID_KEYS:
            if item.get(k) not in (None, ""):
                return f"{k}:{item[k]}"
    return json.dumps(item, sort_keys=True, ensure_ascii=False)


def merge(old: Any, new: Any) -> Any:
    """Union of two versions: no record is lost. For one value that differs, the second version wins unless it is empty."""
    if isinstance(old, dict) and isinstance(new, dict):
        out = dict(old)
        for k, v in new.items():
            out[k] = merge(old[k], v) if k in old else v
        if "public" in (old.get("privacy_status"), new.get("privacy_status")):
            out["privacy_status"] = "public"
        return out
    if isinstance(old, list) and isinstance(new, list):
        items: dict[str, Any] = {}
        for item in old + new:
            k = _key(item)
            items[k] = merge(items[k], item) if k in items else item
        rows = list(items.values())
        if rows and all(isinstance(r, dict) and r.get("created_at") for r in rows):
            rows.sort(key=lambda r: str(r["created_at"]))
        return rows
    return old if new in (None, "") else new


def _from_history(path: Path) -> Any:
    """The newest committed copy that parses, or None."""
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=path.parent, capture_output=True, text=True, encoding="utf-8", timeout=30, check=True).stdout

    try:
        for sha in git("log", "-n", "30", "--format=%H", "--", path.name).split():
            data = _parse(git("show", f"{sha}:./{path.name}"))
            if data is not None:
                return data
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def write(path: Path, data: Any) -> None:
    """Writes through a temporary file, so a run that is killed half way cannot leave a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def read(path: Path, default: Any = None) -> Any:
    """The file's data, repairing the file on disk when it is broken. `default` only when there is no file."""
    if not path.is_file():
        return default
    text = path.read_bytes().decode("utf-8-sig", errors="replace")
    data = _parse(text)
    if data is not None:
        return data
    good = [d for d in (_parse(s) for s in _sides(text)) if d is not None]
    how = "both sides of a git conflict merged"
    if len(good) < 2:  # a side is unreadable: add what history knows to whatever could be read
        past = _from_history(path)
        if past is not None:
            good.insert(0, past)
            how = "restored from git history"
    if not good:
        raise CorruptStateError(f"{path.name} is broken and could not be repaired. Restore it from an older commit on GitHub (nothing was posted).")
    data = good[0]
    for other in good[1:]:
        data = merge(data, other)
    write(path, data)
    print(f"::warning::{path.name} was broken and has been repaired: {how}. Please check it.")
    return data


if __name__ == "__main__":
    for name in sys.argv[1:]:
        if Path(name).is_file():
            read(Path(name))
