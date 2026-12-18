"""Auto apply on public company forms (Greenhouse, Lever). Anything else, or any login/CAPTCHA/extra question, goes to manual apply.

The switch, minimum match and daily cap live in KIRA (dashboard > Jobs > Auto Apply, or Telegram "/jobs auto on").
Resume and contact details also come from the dashboard. Nothing is applied unless that switch is on.

How it is used by run.py:
  applier = AutoApplier.start(log)      # None when auto apply is off / not ready
  applier.offer(new_jobs)               # right after each job site is searched: applies to the good new ones at once
  applier.backlog()                     # at the end: older NEW jobs KIRA is still holding
  applier.close()
"""
from __future__ import annotations

import base64
import json
import os
import re
import tempfile
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from job_utils import JobRecord, dedup_key
from kira_http import HEADERS, base_url, explain

HOSTS = ("boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co")
# Sites that need a login: the session saved by login_once.py is reused (same list as src/jobs/sessions.ts). LinkedIn is deliberately absent.
SITE_HOSTS = {"naukri": ("naukri.com", "www.naukri.com"), "internshala": ("internshala.com", "www.internshala.com"),
              "foundit": ("foundit.in", "www.foundit.in"), "shine": ("shine.com", "www.shine.com")}
MAX_MINUTES = int(os.environ.get("AUTO_APPLY_MAX_MINUTES") or 20)  # whole run, so a slow form can never eat the 40 minute CI limit
DONE_RE = re.compile(r"thank you for applying|application (was |has been )?(submitted|received)", re.I)


def supported(link: str) -> bool:
    p = urlsplit(link or "")
    return p.scheme == "https" and p.hostname in HOSTS


def site_of(link: str) -> str | None:
    p = urlsplit(link or "")
    return next((k for k, hosts in SITE_HOSTS.items() if p.scheme == "https" and p.hostname in hosts), None)


class SessionExpired(Exception):
    pass


APPLY_BTN = re.compile(r"^\s*(easy |1-?click |quick )?apply( now)?\s*$", re.I)
APPLIED_RE = re.compile(r"applied successfully|successfully applied|application (has been |was )?(sent|submitted)|you('ve| have) (already )?applied|thank you for applying", re.I)


def _submit_logged_in(page, url: str) -> bool:
    """One-click apply on a site Boss is logged in to. True only when the page confirms it. A login page raises SessionExpired;
    any question, form or pop-up that needs an answer is never guessed (returns False: manual apply)."""
    page.goto(url, timeout=45000)
    page.wait_for_timeout(3000)
    if "login" in page.url.lower() or page.locator("input[type=password]:visible").count():
        raise SessionExpired
    if APPLIED_RE.search(page.inner_text("body")):
        return False  # already applied earlier (maybe by hand): KIRA keeps it in the queue, nothing to click
    button = page.get_by_role("button", name=APPLY_BTN)
    if not button.count():
        button = page.get_by_role("link", name=APPLY_BTN)
    if not button.count():
        return False  # only "apply on company site" or no button: manual
    button.first.click()
    page.wait_for_timeout(5000)
    if "login" in page.url.lower() or page.locator("input[type=password]:visible").count():
        raise SessionExpired
    text = page.inner_text("body")
    if re.search(r"applied successfully|successfully applied|application (has been |was )?(sent|submitted)", text, re.I):
        return True
    return False  # a questionnaire or an unknown screen appeared: leave it for Boss


def _call(path: str, body: dict | None = None, timeout: int = 20) -> dict:
    headers = {**HEADERS, "x-ingest-key": os.environ.get("INGEST_KEY", "").strip()}
    data = None
    if body is not None:
        data, headers["content-type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(f"{base_url()}{path}", data=data, headers=headers, method="POST" if body is not None else "GET")
    return json.loads(urllib.request.urlopen(req, timeout=timeout).read())


def _submit(page, url: str, who: dict, resume: Path) -> bool:
    """Fill one form and submit it. True only when the page itself confirms the application."""
    if urlsplit(url).hostname == "jobs.lever.co" and not url.rstrip("/").endswith("/apply"):
        url = url.split("?")[0].rstrip("/") + "/apply"
    page.goto(url, timeout=45000)
    parts = who["name"].split() or [who["name"]]
    for sel, value in (("#first_name", parts[0]), ("#last_name", parts[-1]), ("input[name=name]", " ".join(parts)),
                       ("input[type=email]", who["email"]), ("input[type=tel], input[name=phone]", who["phone"])):
        loc = page.locator(sel)
        if loc.count():
            loc.first.fill(value)
    files = page.locator("input[type=file]")
    if not files.count():
        return False
    files.first.set_input_files(str(resume))
    page.wait_for_timeout(3000)
    if page.locator("iframe[src*=captcha]:visible").count():
        return False
    if not page.evaluate("[...document.forms].every(f => f.checkValidity())"):
        return False  # required questions we must not guess
    page.get_by_role("button", name=re.compile("submit", re.I)).first.click()
    page.wait_for_timeout(8000)
    return bool(DONE_RE.search(page.inner_text("body")))


class AutoApplier:
    def __init__(self, plan: dict, who: dict, resume: Path, log):
        self.min = int(plan.get("min") or 70)
        self.left = int(plan.get("left") or 0)
        self.plan_backlog = plan.get("backlog") or []
        self.who, self.resume, self.log = who, resume, log
        self.sessions: dict[str, Path] = {}  # site -> saved login (storage_state file)
        self.tried: set[str] = set()
        self.applied = self.manual = 0
        self.deadline = time.monotonic() + MAX_MINUTES * 60
        self._pw = self._browser = None

    # ---------------------------------------------------------------- start
    @classmethod
    def start(cls, log) -> "AutoApplier | None":
        if not base_url() or not os.environ.get("INGEST_KEY", "").strip():
            log("Auto apply off: KIRA_URL / INGEST_KEY not set")
            return None
        try:
            plan = _call("/ingest/auto-apply")
        except Exception as e:  # noqa: BLE001
            log(f"Auto apply off: could not read the setting from KIRA ({explain(e)})")
            return None
        if not plan.get("enabled"):
            log("Auto apply is OFF (turn it on: dashboard > Jobs > Auto Apply)")
            return None
        if int(plan.get("left") or 0) < 1:
            log(f"Auto apply: today's limit of {plan.get('limit')} is already used")
            return None
        try:
            d = _call("/ingest/job-resume", timeout=30)
        except Exception as e:  # noqa: BLE001
            log(f"Auto apply off: could not read the resume from KIRA ({explain(e)})")
            return None
        who = {k: (d.get(k) or "").strip() for k in ("name", "email", "phone")}
        if not d.get("b64") or not all(who.values()):
            log("Auto apply off: upload your PDF resume in the dashboard and fill name, email, phone")
            return None
        # a private temp file: never overwrites a resume you keep in input/
        resume = Path(tempfile.mkdtemp(prefix="kira_resume_")) / "resume.pdf"
        resume.write_bytes(base64.b64decode(d["b64"]))
        self = cls(plan, who, resume, log)
        for site in plan.get("sites") or []:
            try:
                state = _call(f"/ingest/job-session?site={site}").get("state")
            except Exception as e:  # noqa: BLE001
                log(f"Auto apply: {site} login could not be loaded ({explain(e)})")
                continue
            if state:
                path = resume.parent / f"{site}.json"
                path.write_text(state)
                self.sessions[site] = path
        extra = f" + logged-in sites: {', '.join(self.sessions)}" if self.sessions else ""
        log(f"Auto apply ON: {plan['min']}%+ matches, up to {plan['left']} more today{extra}")
        return self

    # ---------------------------------------------------------------- apply
    def _browser_or_none(self):
        if self._browser:
            return self._browser
        try:
            from playwright.sync_api import sync_playwright
            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch()
        except Exception as e:  # noqa: BLE001
            self.log(f"Auto apply off: browser could not start ({type(e).__name__})")
            self.left = 0
        return self._browser

    def _apply_one(self, job: JobRecord) -> None:
        browser = self._browser_or_none()
        if not browser:
            return
        body = {"company": job.company, "title": job.title}
        try:
            if not _call("/ingest/jobs/apply", {**body, "state": "claim"}).get("ok"):
                return  # already handled earlier, or today's limit is reached: never apply twice
            self.left -= 1
            site = site_of(job.apply_link)
            context = browser.new_context(storage_state=str(self.sessions[site])) if site else browser.new_context()
            page = context.new_page()
            try:
                ok = _submit_logged_in(page, job.apply_link) if site else _submit(page, job.apply_link, self.who, self.resume)
            except SessionExpired:
                self._expired(site, job)
                ok = False
            finally:
                context.close()
            _call("/ingest/jobs/apply", {**body, "state": "applied" if ok else "manual"})
            self.applied, self.manual = self.applied + ok, self.manual + (not ok)
            self.log(f"Auto apply {job.company} ({job.title}): {'APPLIED' if ok else 'manual'}")
        except Exception as e:  # noqa: BLE001 - the job stays queued for manual apply
            self.manual += 1
            self.log(f"Auto apply {job.company}: check manually ({type(e).__name__})")

    def _expired(self, site: str, job: JobRecord) -> None:
        """The saved login stopped working: stop using it this run and tell KIRA (it messages Boss to log in again)."""
        self.sessions.pop(site, None)
        self.log(f"Auto apply: {site} login expired, run login_once.py {site} again")
        try:
            _call("/ingest/job-session", {"site": site, "expired": True})
        except Exception:  # noqa: BLE001
            pass

    def offer(self, jobs: list[JobRecord]) -> None:
        """Apply to the good ones in `jobs` (best match first) until today's budget or the run's time is used up."""
        picks = sorted((j for j in jobs if (j.match_pct or 0) >= self.min and (supported(j.apply_link) or site_of(j.apply_link) in self.sessions)), key=lambda j: -(j.match_pct or 0))
        for job in picks:
            key = dedup_key(job.company, job.title)
            site = site_of(job.apply_link)
            if key in self.tried or (site and site not in self.sessions):  # login died earlier in this loop: do not claim
                continue
            if self.left < 1 or time.monotonic() > self.deadline:
                return
            self.tried.add(key)
            self._apply_one(job)

    def backlog(self) -> None:
        """Older NEW jobs KIRA still holds (found by an earlier run, or before auto apply was switched on)."""
        old = [JobRecord(title=j["title"], company=j["company"], location="", apply_link=j["apply_link"], match_pct=int(j["match_pct"]))
               for j in self.plan_backlog]
        if old:
            self.log(f"Auto apply: {len(old)} older job(s) waiting")
            self.offer(old)

    def close(self) -> None:
        if self.applied or self.manual:
            self.log(f"Auto apply summary: {self.applied} applied, {self.manual} left for manual apply")
        for closer in (getattr(self._browser, "close", None), getattr(self._pw, "stop", None)):
            try:
                if closer:
                    closer()
            except Exception:  # noqa: BLE001
                pass
        self._browser = self._pw = None
        try:
            self.resume.unlink(missing_ok=True)
            self.resume.parent.rmdir()
        except OSError:
            pass
