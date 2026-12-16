"""Auto apply on public company forms (Greenhouse, Lever). Anything else, or any login/CAPTCHA/extra question, goes to manual apply.
Off unless AUTO_APPLY=true. Resume and contact details come from the dashboard."""
from __future__ import annotations

import base64
import json
import os
import re
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from kira_http import HEADERS, base_url

HOSTS = ("boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co")
RESUME = Path(__file__).resolve().parent / "input" / "resume.pdf"


def _kira(job, state):
    req = urllib.request.Request(f"{base_url()}/ingest/jobs/apply", json.dumps({"company": job.company, "title": job.title, "state": state}).encode(),
                                 {**HEADERS, "content-type": "application/json", "x-ingest-key": os.environ.get("INGEST_KEY", "")})
    return json.loads(urllib.request.urlopen(req, timeout=20).read()).get("ok") is True


def _submit(page, url):
    if urlsplit(url).hostname == "jobs.lever.co" and not url.rstrip("/").endswith("/apply"):
        url = url.split("?")[0].rstrip("/") + "/apply"
    page.goto(url, timeout=45000)
    name = os.environ["APPLY_NAME"].split()
    for sel, value in (("#first_name", name[0]), ("#last_name", name[-1]), ("input[name=name]", " ".join(name)),
                       ("input[type=email]", os.environ["APPLY_EMAIL"]), ("input[type=tel], input[name=phone]", os.environ["APPLY_PHONE"])):
        if page.locator(sel).count():
            page.locator(sel).first.fill(value)
    page.locator("input[type=file]").first.set_input_files(str(RESUME))
    page.wait_for_timeout(3000)
    if page.locator("iframe[src*=captcha]:visible").count():
        return False
    if not page.evaluate("[...document.forms].every(f => f.checkValidity())"):
        return False  # required questions we must not guess
    page.get_by_role("button", name=re.compile("submit", re.I)).first.click()
    page.wait_for_timeout(8000)
    return bool(re.search("thank you for applying|application (was |has been )?(submitted|received)", page.inner_text("body"), re.I))


def _from_kira():
    """Resume PDF, name, email and phone come from the dashboard."""
    req = urllib.request.Request(f"{base_url()}/ingest/job-resume", headers={**HEADERS, "x-ingest-key": os.environ.get("INGEST_KEY", "")})
    d = json.loads(urllib.request.urlopen(req, timeout=30).read())
    if d.get("b64"):
        RESUME.parent.mkdir(exist_ok=True)
        RESUME.write_bytes(base64.b64decode(d["b64"]))
    for key in ("name", "email", "phone"):
        if d.get(key):
            os.environ[f"APPLY_{key.upper()}"] = d[key]


def run(jobs, log):
    need = ("APPLY_NAME", "APPLY_EMAIL", "APPLY_PHONE", "KIRA_URL", "INGEST_KEY")
    if os.environ.get("AUTO_APPLY") != "true":
        return
    try:
        _from_kira()
    except Exception as e:  # noqa: BLE001
        log(f"Auto apply: could not read the resume from KIRA ({type(e).__name__})")
    if not all(os.environ.get(k, "").strip() for k in need) or not RESUME.is_file():
        log("Auto apply skipped: upload your PDF resume in the dashboard and check name, email, phone")
        return
    minimum = int(os.environ.get("AUTO_APPLY_MIN") or 70)
    picks = [j for j in jobs if (j.match_pct or 0) >= minimum and urlsplit(j.apply_link or "").hostname in HOSTS][:10]
    if not picks:
        log("Auto apply: no supported forms this run; all jobs are for manual apply")
        return
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for job in picks:
            try:
                if not _kira(job, "claim"):  # already handled earlier: never apply twice
                    continue
                page = browser.new_page()
                ok = _submit(page, job.apply_link)
                page.close()
                _kira(job, "applied" if ok else "manual")
                log(f"Auto apply {job.company}: {'applied' if ok else 'manual'}")
            except Exception as e:  # noqa: BLE001
                log(f"Auto apply {job.company}: check manually ({type(e).__name__})")
        browser.close()
