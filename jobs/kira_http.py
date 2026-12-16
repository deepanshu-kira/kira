"""Small shared helpers for calling KIRA: clean base URL, headers, readable HTTP errors."""
from __future__ import annotations

import os
import urllib.error
from urllib.parse import urlsplit

# Cloudflare can block the default "Python-urllib" agent, so send our own.
HEADERS = {"user-agent": "KIRA-pipeline/1.0"}


def base_url() -> str:
    raw = os.environ.get("KIRA_URL", "").strip()
    if not raw:
        return ""
    p = urlsplit(raw if "://" in raw else "https://" + raw)
    return f"{p.scheme}://{p.netloc}"  # drops /dashboard or a trailing slash


def explain(exc: Exception) -> str:
    if not isinstance(exc, urllib.error.HTTPError):
        return type(exc).__name__
    hint = {403: "INGEST_KEY in GitHub and in the Worker do not match (or Cloudflare blocked the request)",
            404: "Worker has no INGEST_KEY (16+ characters), is not deployed, or KIRA_URL is wrong",
            500: "Worker error: run the database migrations and check `npx wrangler tail`"}.get(exc.code, "see `npx wrangler tail`")
    return f"HTTP {exc.code}: {hint}"
