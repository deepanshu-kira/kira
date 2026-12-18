"""Push this run's matched jobs to KIRA (POST /ingest/jobs) so they land in the dashboard's Jobs tab.

Optional: without KIRA_URL and INGEST_KEY nothing is sent. Never raises, never prints secrets.
KIRA de-duplicates by company+title, so sending the same job again is harmless and never resets its status.
"""

from __future__ import annotations

import json
import os
import urllib.request

from kira_http import HEADERS, base_url, explain
from job_utils import JobRecord, dedup_key, format_dt

BATCH = 40


def to_payload(job: JobRecord) -> dict:
    return {
        "key": dedup_key(job.company, job.title)[:160],
        "title": job.title, "company": job.company, "location": job.location, "salary": job.salary,
        "source": job.source, "apply_link": job.apply_link, "posted": format_dt(job.posted_date),
        "match_pct": int(job.match_pct or 0), "skills": job.skills_matched,
        "description": (job.description or "")[:600],
    }


def push_jobs(jobs: list[JobRecord], sent_keys: set[str] | None = None) -> tuple[int, str]:
    """Send these jobs, skipping keys already in `sent_keys` (the run keeps one set, so pushing source by source
    and again at the end never repeats a job). Returns (jobs sent, short status text)."""
    sent_keys = set() if sent_keys is None else sent_keys
    base, key = base_url(), os.environ.get("INGEST_KEY", "").strip()
    if not base or not key:
        return 0, "KIRA sync skipped (KIRA_URL / INGEST_KEY not set)"
    payloads = [to_payload(j) for j in jobs if j.title and j.company]
    payloads = [p for p in payloads if p["key"] not in sent_keys]
    sent = 0
    try:
        for i in range(0, len(payloads), BATCH):
            chunk = payloads[i:i + BATCH]
            req = urllib.request.Request(
                f"{base}/ingest/jobs", data=json.dumps({"jobs": chunk}).encode(), method="POST",
                headers={**HEADERS, "content-type": "application/json", "x-ingest-key": key},
            )
            urllib.request.urlopen(req, timeout=30).read()
            sent_keys.update(p["key"] for p in chunk)
            sent += len(chunk)
    except Exception as exc:  # noqa: BLE001
        return sent, f"KIRA sync stopped after {sent}/{len(payloads)} jobs: {explain(exc)}"
    return sent, f"KIRA sync: sent {sent} jobs"


def push(results_by_source: dict[str, list[JobRecord]], sent_keys: set[str] | None = None) -> tuple[int, str]:
    """Final sweep at the end of a run: sends whatever was not already sent. Returns (jobs sent, short status text)."""
    return push_jobs([j for js in results_by_source.values() for j in js], sent_keys)
