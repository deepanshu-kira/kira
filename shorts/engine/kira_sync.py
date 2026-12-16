"""Tell KIRA about a finished Short so the dashboard's Shorts tab and Telegram can show it.

Optional: without KIRA_URL and INGEST_KEY this does nothing. Never raises, never prints secrets.
"""

from __future__ import annotations

import json
import os
import urllib.request
from urllib.parse import urlsplit


UA = "KIRA-pipeline/1.0"  # Cloudflare can block the default Python agent


def _base() -> str:
    raw = os.environ.get("KIRA_URL", "").strip()
    if not raw:
        return ""
    p = urlsplit(raw if "://" in raw else "https://" + raw)
    return f"{p.scheme}://{p.netloc}"


def push(record: dict) -> bool:
    base, key = _base(), os.environ.get("INGEST_KEY", "")
    if not base or not key:
        return False
    keep = ("ist_day", "theme", "topic", "title", "video_id", "dry_run", "idea_id", "source", "quality", "notes", "publish", "privacy_status")
    data = {k: record.get(k) for k in keep}
    data["privacy"] = record.get("privacy_status")
    body = json.dumps(data).encode()
    try:
        req = urllib.request.Request(
            f"{base}/ingest/short", data=body, method="POST",
            headers={"content-type": "application/json", "x-ingest-key": key, "user-agent": UA},
        )
        urllib.request.urlopen(req, timeout=20).read()
        return True
    except Exception:
        return False


def next_idea() -> dict | None:
    """The oldest idea Boss queued in KIRA (dashboard or /short idea), or None. Never raises."""
    base, key = _base(), os.environ.get("INGEST_KEY", "")
    if not base or not key:
        return None
    try:
        req = urllib.request.Request(f"{base}/ingest/short/idea", headers={"x-ingest-key": key, "user-agent": UA})
        data = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8"))
        idea = data.get("idea") if isinstance(data, dict) else None
        if isinstance(idea, dict) and isinstance(idea.get("id"), int) and isinstance(idea.get("text"), str) and idea["text"].strip():
            return {"id": idea["id"], "text": idea["text"].strip()[:1500]}
    except Exception:
        pass
    return None
