"""Push this run's matched jobs to KIRA (POST /ingest/jobs) so they land in the dashboard's Jobs tab.

Optional: without KIRA_URL and INGEST_KEY nothing is sent. Never raises, never prints secrets.
KIRA de-duplicates by company+title, so sending the same job again is harmless and never resets its status.
"""

from __future__ import annotations

import json
import os
import urllib.request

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


def push(results_by_source: dict[str, list[JobRecord]]) -> tuple[int, str]:
    """Returns (jobs sent, short status text)."""
    base, key = os.environ.get("KIRA_URL", "").rstrip("/"), os.environ.get("INGEST_KEY", "")
    if base and "://" not in base:
        base = "https://" + base  # secret saved without https://
    if not base or not key:
        return 0, "KIRA sync skipped (KIRA_URL / INGEST_KEY not set)"
    jobs = [to_payload(j) for js in results_by_source.values() for j in js if j.title and j.company]
    sent = 0
    try:
        for i in range(0, len(jobs), BATCH):
            body = json.dumps({"jobs": jobs[i:i + BATCH]}).encode()
            req = urllib.request.Request(
                f"{base}/ingest/jobs", data=body, method="POST",
                headers={"content-type": "application/json", "x-ingest-key": key},
            )
            urllib.request.urlopen(req, timeout=30).read()
            sent += len(jobs[i:i + BATCH])
    except Exception as exc:  # noqa: BLE001
        return sent, f"KIRA sync stopped after {sent}/{len(jobs)} jobs: {type(exc).__name__}"
    return sent, f"KIRA sync: sent {sent} jobs"
