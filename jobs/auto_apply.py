"""Auto apply on public company forms (Greenhouse, Lever). Anything else, or any login/CAPTCHA/extra question, goes to manual apply.

The switch, minimum match and daily cap live in KIRA (dashboard > Jobs > Auto Apply, or Telegram "/jobs auto on").
Resume and contact details also come from the dashboard. Nothing is applied unless that switch is on.

How it is used by run.py:
  applier = AutoApplier.start(log)      # None when auto apply is off / not ready
  applier.offer(new_jobs)               # right after each job site is searched: applies to the good new ones at once
  applier.backlog()                     # at the end: older NEW jobs KIRA is still holding
  applier.close()                       # sends the run's result to KIRA (dashboard + Telegram)

"Auto apply abhi chalao" (dashboard / Telegram) gives KIRA's plan {"now": true}: that one run applies even though the saved switch is off, and
the result is always reported, also when nothing could be done (with the reason).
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


def _report(body: dict) -> None:
    """Sends the run's result to KIRA, which shows it on the dashboard and in Telegram. Never raises."""
    try:
        _call("/ingest/auto-apply/result", body, timeout=30)
    except Exception:  # noqa: BLE001
        pass


def _skip(plan: dict, log, reason: str) -> None:
    """Auto apply did not run. Quiet for a scheduled run; a run Boss asked for ("now") reports why."""
    log(f"Auto apply off: {reason}")
    if plan.get("now"):
        _report({"manual_run": True, "applied": 0, "manual": 0, "error": 0, "found": 0, "reason": reason, "items": []})


# site ke apne Apply buttons; na milein to role/name se dhoondte hain
APPLY_SELECTORS = {"naukri": "#apply-button", "internshala": "#easy_apply_button, #top_easy_apply_button"}
CONFIRM_RE = re.compile(r"applied successfully|successfully applied|application (has been |was )?(sent|submitted)", re.I)


def _login_wall(page) -> bool:
    return "login" in page.url.lower() or bool(page.locator("input[type=password]:visible").count())


def _apply_button(page, site: str | None):
    finds = [page.locator(APPLY_SELECTORS[site])] if site in APPLY_SELECTORS else []
    finds += [page.get_by_role("button", name=APPLY_BTN), page.get_by_role("link", name=APPLY_BTN)]
    return next((f.first for f in finds if f.count() and f.first.is_visible()), None)


def _submit_logged_in(page, url: str) -> bool:
    """One-click apply on a site Boss is logged in to. True only when the page confirms it. A login page raises SessionExpired;
    any question, form or pop-up that needs an answer is never guessed (returns False: manual apply)."""
    LAST["note"] = ""
    try:
        page.goto(url, timeout=45000)
    except Exception:  # noqa: BLE001 - nothing clicked yet, so one retry is safe
        page.goto(url, timeout=60000)
    button = None
    for _ in range(10):  # the button is drawn by script: wait for it instead of one fixed delay
        page.wait_for_timeout(1000)
        if _login_wall(page):
            raise SessionExpired
        if APPLIED_RE.search(page.inner_text("body")):
            LAST["note"] = "pehle se apply kiya hua lagta hai: check karke Mark as applied dabao"
            return False
        button = _apply_button(page, site_of(url))
        if button:
            break
    if not button:
        LAST["note"] = "one-click Apply button nahi mila (company site par apply, ya job band)"
        return False
    button.click()
    for _ in range(15):
        page.wait_for_timeout(1000)
        if _login_wall(page):
            raise SessionExpired
        if CONFIRM_RE.search(page.inner_text("body")):
            return True
    LAST["note"] = "Apply dabaya par confirmation nahi mila (sawal puche honge): khud check karo"
    return False


LAST = {"note": ""}  # why the last form was left for Boss (read once by _apply_one)
FIELD_MAP = [(re.compile(r"linked\s*in", re.I), "linkedin"), (re.compile(r"github", re.I), "github"), (re.compile(r"portfolio|personal (web)?site|website|personal url", re.I), "portfolio"),
             (re.compile(r"expected.*(ctc|salary|compensation)|(salary|compensation).*expect", re.I), "expected_ctc"), (re.compile(r"current.*(ctc|salary|compensation)", re.I), "current_ctc"),
             (re.compile(r"notice", re.I), "notice_period"), (re.compile(r"current (city|location)|^location|city", re.I), "location")]
LABEL_JS = "e => ((e.labels && e.labels[0] ? e.labels[0].innerText : '') || e.getAttribute('aria-label') || e.placeholder || e.name || '').trim()"


def _fill_known(page, who: dict) -> list[str]:
    """Fills EMPTY text boxes whose label clearly asks for something Boss saved (LinkedIn, salary, notice period ...). Yes/No and legal questions are never guessed."""
    done: list[str] = []
    try:
        boxes = page.locator("input:visible, textarea:visible").all()
    except Exception:  # noqa: BLE001
        return done
    for box in boxes[:60]:
        try:
            kind = (box.get_attribute("type") or "text").lower()
            if kind not in ("text", "url", "tel", "number") and box.evaluate("e => e.tagName") != "TEXTAREA":
                continue
            if box.input_value():
                continue
            label = box.evaluate(LABEL_JS)
            for rx, key in FIELD_MAP:
                if who.get(key) and rx.search(label):
                    box.fill(str(who[key])[:200])
                    done.append(key)
                    break
        except Exception:  # noqa: BLE001
            continue
    return done


def _unanswered(page) -> str:
    """Names (max 3) of the required questions still empty, so the report says WHAT Boss must answer."""
    try:
        labels = page.evaluate("[...document.querySelectorAll(':invalid')].map(e => ((e.labels && e.labels[0] ? e.labels[0].innerText : '') || e.getAttribute('aria-label') || e.name || '').trim()).filter(Boolean)")
    except Exception:  # noqa: BLE001
        return ""
    return ", ".join(list(dict.fromkeys(str(x)[:40] for x in labels))[:3])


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
    LAST["note"] = ""
    files = page.locator("input[type=file]")
    if not files.count():
        LAST["note"] = "form mein resume upload ka box nahi mila"
        return False
    files.first.set_input_files(str(resume))
    page.wait_for_timeout(3000)
    filled = _fill_known(page, who)
    if page.locator("iframe[src*=captcha]:visible").count():
        LAST["note"] = "captcha hai: khud apply karo"
        return False
    if not page.evaluate("[...document.forms].every(f => f.checkValidity())"):
        ask = _unanswered(page)
        LAST["note"] = f"extra sawal: {ask}" if ask else "required sawal bache hain"
        return False  # required questions we must not guess
    if who.get("dry"):
        LAST["note"] = "TEST: form poora bhar gaya" + (f" ({', '.join(filled)} bhare)" if filled else "") + ", Submit nahi kiya"
        return False
    page.get_by_role("button", name=re.compile("submit", re.I)).first.click()
    page.wait_for_timeout(8000)
    done = bool(DONE_RE.search(page.inner_text("body")))
    if not done:
        LAST["note"] = "submit dabaya par confirmation nahi dikhi: Instagram ki tarah apni application check karo"
    return done


class AutoApplier:
    def __init__(self, plan: dict, who: dict, resume: Path, log):
        self.min = int(plan.get("min") or 70)
        self.left = int(plan.get("left") or 0)
        self.plan_backlog = plan.get("backlog") or []
        self.who, self.resume, self.log = who, resume, log
        self.sessions: dict[str, Path] = {}  # site -> saved login (storage_state file)
        self.tried: set[str] = set()
        self.applied = self.manual = 0
        self.dry = bool(plan.get("dry"))  # test run: forms are filled, Submit is never pressed, KIRA's job status is not touched
        self.verified: set[str] = set()
        if self.dry:
            self.left = max(self.left, 10)  # a test run does not use up (or need) the daily budget
        self.now = bool(plan.get("now"))  # pressed "Auto apply abhi chalao": always report
        self.items: list[dict] = []  # one line per job this run tried: company, title, match, outcome (applied / manual / error), note
        self.found = 0  # good jobs (match + supported form) this run looked at
        self.reason = ""  # why the run stopped early (daily limit, time limit, browser)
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
        if int(plan.get("left") or 0) < 1 and not plan.get("dry"):
            _skip(plan, log, f"aaj ki limit ({plan.get('limit')} apply) poori ho chuki hai")
            return None
        try:
            d = _call("/ingest/job-resume", timeout=30)
        except Exception as e:  # noqa: BLE001
            _skip(plan, log, f"resume KIRA se nahi padh paaya ({explain(e)})")
            return None
        who = {k: (d.get(k) or "").strip() for k in ("name", "email", "phone")}
        extra = {k: str(d.get(k) or "").strip() for k in ("linkedin", "github", "portfolio", "expected_ctc", "current_ctc", "notice_period", "location")}
        if not d.get("b64") or not all(who.values()):
            _skip(plan, log, "PDF resume upload karo aur naam, email, phone bharo (dashboard > Jobs > Profile)")
            return None
        # a private temp file: never overwrites a resume you keep in input/
        resume = Path(tempfile.mkdtemp(prefix="kira_resume_")) / "resume.pdf"
        resume.write_bytes(base64.b64decode(d["b64"]))
        self = cls(plan, {**extra, **who, "dry": bool(plan.get("dry"))}, resume, log)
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
            self.reason = "browser GitHub par start nahi hua"
            self.left = 0
        return self._browser

    def _note(self, job: JobRecord, outcome: str, note: str = "") -> None:
        self.items.append({"company": job.company[:80], "title": job.title[:120], "match": int(job.match_pct or 0), "outcome": outcome, "note": note[:120]})

    def _apply_one(self, job: JobRecord) -> None:
        browser = self._browser_or_none()
        if not browser:
            return
        body = {"company": job.company, "title": job.title}
        try:
            if not self.dry and not _call("/ingest/jobs/apply", {**body, "state": "claim"}).get("ok"):
                return  # already handled earlier, refused by Boss's rules / today's limit: never apply twice
            self.left -= 1
            site = site_of(job.apply_link)
            expired = False
            LAST["note"] = ""
            context = browser.new_context(storage_state=str(self.sessions[site])) if site else browser.new_context()
            page = context.new_page()
            try:
                ok = _submit_logged_in(page, job.apply_link) if site else _submit(page, job.apply_link, self.who, self.resume)
                if site and site not in self.verified:
                    self._verify(site)
            except SessionExpired:
                self._expired(site, job)
                ok, expired = False, True
            finally:
                context.close()
            if not self.dry:
                _call("/ingest/jobs/apply", {**body, "state": "applied" if ok else "manual"})
            self.applied, self.manual = self.applied + ok, self.manual + (not ok)
            why = LAST["note"] or ("login wali site: khud apply karo" if site else "captcha ya extra sawal wala form: khud apply karo")
            self._note(job, "applied" if ok else "manual", "" if ok else f"{site} ka login expire: dashboard > Jobs > Login se dobara jodo" if expired else why)
            self.log(f"Auto apply {job.company} ({job.title}): {'APPLIED' if ok else 'manual'}")
        except Exception as e:  # noqa: BLE001 - the job stays queued for manual apply
            self.manual += 1
            self._note(job, "error", f"{type(e).__name__}: job queue mein hai, khud check karo")
            self.log(f"Auto apply {job.company}: check manually ({type(e).__name__})")

    def _verify(self, site: str) -> None:
        """The saved login worked in this run: tell KIRA (the dashboard shows 'last worked')."""
        self.verified.add(site)
        try:
            _call("/ingest/job-session", {"site": site, "verified": True})
        except Exception:  # noqa: BLE001
            pass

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
                self.reason = self.reason or ("aaj ki limit poori ho gayi, baaki jobs agle run mein" if self.left < 1 else f"{MAX_MINUTES} minute ka time poora ho gaya, baaki jobs agle run mein")
                return
            self.tried.add(key)
            self.found += 1
            self._apply_one(job)

    def backlog(self) -> None:
        """Older NEW jobs KIRA still holds (found by an earlier run, or before auto apply was switched on)."""
        old = [JobRecord(title=j["title"], company=j["company"], location="", apply_link=j["apply_link"], match_pct=int(j["match_pct"]))
               for j in self.plan_backlog]
        if old:
            self.log(f"Auto apply: {len(old)} older job(s) waiting")
            self.offer(old)

    def summary(self) -> dict:
        count = lambda o: sum(1 for i in self.items if i["outcome"] == o)  # noqa: E731
        out = {"manual_run": self.now, "applied": count("applied"), "manual": count("manual"), "error": count("error"), "found": self.found,
               "reason": self.reason, "items": self.items[:40]}
        if self.dry:
            out["dry"] = True
        return out

    def close(self) -> None:
        if self.applied or self.manual:
            self.log(f"Auto apply summary: {self.applied} applied, {self.manual} left for manual apply")
        if self.items or self.now:  # a scheduled run that did nothing stays quiet; a run Boss asked for always answers
            _report(self.summary())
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
