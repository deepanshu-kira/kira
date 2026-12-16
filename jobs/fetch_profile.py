"""Writes input/search_profile.txt for the job finder.

Order: 1) the profile KIRA built from your resume (GET KIRA_URL/ingest/job-profile), 2) the JOB_SEARCH_PROFILE secret as a fallback.
Exits with a plain message if neither exists, so the workflow log tells you what to do. Never prints secrets.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request
from pathlib import Path

TARGET = Path(__file__).resolve().parent / "input" / "search_profile.txt"


def from_kira() -> str | None:
    base, key = os.environ.get("KIRA_URL", "").rstrip("/"), os.environ.get("INGEST_KEY", "")
    if base and "://" not in base:
        base = "https://" + base  # secret saved without https://
    if not base or not key:
        return None
    try:
        req = urllib.request.Request(f"{base}/ingest/job-profile", headers={"x-ingest-key": key})
        data = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8"))
    except Exception as e:  # noqa: BLE001
        print(f"KIRA profile not reachable ({type(e).__name__}); trying the JOB_SEARCH_PROFILE secret")
        return None
    if isinstance(data, dict) and data.get("ready") is True and isinstance(data.get("search_profile"), str) and "roles:" in data["search_profile"]:
        return data["search_profile"]
    print("KIRA says the profile is not ready yet (resume not uploaded or some required details are missing)")
    return None


def main() -> int:
    text = from_kira()
    source = "KIRA (your uploaded resume)"
    if not text:
        text = os.environ.get("JOB_SEARCH_PROFILE", "").strip()
        source = "JOB_SEARCH_PROFILE secret"
    if not text:
        print("No search profile. Upload your resume in KIRA's dashboard (Jobs > Profile) and fill the questions it shows, "
              "or add the JOB_SEARCH_PROFILE secret (see docs/JOBS.md).", file=sys.stderr)
        return 1
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(text.rstrip() + "\n", encoding="utf-8")
    print(f"Search profile written from {source}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
