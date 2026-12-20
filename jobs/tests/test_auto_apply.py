"""Offline test for auto apply (fake KIRA, fake browser form). Run: cd jobs && python -m pytest -q"""

import base64
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import auto_apply  # noqa: E402
from job_utils import JobRecord  # noqa: E402

GH = "https://boards.greenhouse.io/acme/jobs/"


def job(i, pct=85, link=None, company="Acme"):
    return JobRecord(title=f"Dev {i}", company=company, location="Noida", apply_link=link or f"{GH}{i}", match_pct=pct)


class FakeKira:
    """Stands in for the KIRA Worker: /ingest/auto-apply, /ingest/job-resume, /ingest/jobs/apply."""

    def __init__(self, plan=None, resume=True):
        self.plan = {"enabled": True, "min": 70, "limit": 5, "left": 5, "backlog": [], **(plan or {})}
        self.resume = resume
        self.calls = []
        self.reports = []  # what the run sent to /ingest/auto-apply/result
        self.state = {}  # (company, title) -> new / queued / applied

    def __call__(self, path, body=None, timeout=20):
        if path == "/ingest/auto-apply":
            return self.plan
        if path == "/ingest/job-resume":
            return {"b64": base64.b64encode(b"%PDF-1.4").decode() if self.resume else "", "name": "Deep Yadav", "email": "d@x.in", "phone": "9999999999"}
        if path == "/ingest/auto-apply/result":
            self.reports.append(body)
            return {"ok": True}
        key = (body["company"], body["title"])
        self.calls.append((key[1], body["state"]))
        cur = self.state.get(key, "new")
        if body["state"] == "claim":
            ok = cur == "new"
            self.state[key] = "queued" if ok else cur
            return {"ok": ok}
        ok = cur == "queued"
        if ok:
            self.state[key] = "applied" if body["state"] == "applied" else "queued"
        return {"ok": ok}


def make(monkeypatch, kira, submit_ok=True, log=None):
    monkeypatch.setenv("KIRA_URL", "https://kira.example")
    monkeypatch.setenv("INGEST_KEY", "k" * 20)
    monkeypatch.setattr(auto_apply, "_call", kira)
    submitted = []

    def fake_submit(page, url, who, resume):
        submitted.append(url)
        assert who["email"] == "d@x.in" and resume.read_bytes().startswith(b"%PDF")
        if isinstance(submit_ok, Exception):
            raise submit_ok
        return submit_ok

    class Ctx:
        def new_page(self):
            return object()

        def close(self):
            pass

    class Browser:
        def new_context(self, storage_state=None):
            return Ctx()

        def close(self):
            pass

    monkeypatch.setattr(auto_apply, "_submit", fake_submit)
    monkeypatch.setattr(auto_apply.AutoApplier, "_browser_or_none", lambda self: Browser())
    applier = auto_apply.AutoApplier.start((log if log is not None else []).append)
    return applier, submitted


def test_off_when_switch_is_off_or_limit_used_or_no_resume(monkeypatch):
    for kira in (FakeKira({"enabled": False}), FakeKira({"left": 0}), FakeKira(resume=False)):
        applier, _ = make(monkeypatch, kira)
        assert applier is None


def test_off_without_kira_config(monkeypatch):
    monkeypatch.delenv("KIRA_URL", raising=False)
    monkeypatch.delenv("INGEST_KEY", raising=False)
    assert auto_apply.AutoApplier.start(lambda m: None) is None


def test_applies_only_good_supported_jobs_best_first_and_never_twice(monkeypatch):
    kira = FakeKira()
    applier, submitted = make(monkeypatch, kira)
    jobs = [job(1, 75), job(2, 95), job(3, 40), job(4, 90, link="https://www.naukri.com/job-4"), job(5, 80, link="http://jobs.lever.co/x/5")]
    applier.offer(jobs)
    applier.offer(jobs)  # the same jobs again (e.g. from another site): nothing new happens
    assert submitted == [f"{GH}2", f"{GH}1"]
    assert (applier.applied, applier.manual) == (2, 0)
    assert kira.state[("Acme", "Dev 2")] == "applied" and ("Acme", "Dev 3") not in kira.state


def test_budget_stops_at_left_and_failed_form_goes_to_manual(monkeypatch):
    kira = FakeKira({"left": 2})
    applier, _ = make(monkeypatch, kira, submit_ok=False)
    applier.offer([job(i, 90 - i) for i in range(1, 6)])
    assert (applier.applied, applier.manual) == (0, 2)
    assert [c for c in kira.calls if c[1] == "claim"] == [("Dev 1", "claim"), ("Dev 2", "claim")]
    assert kira.state[("Acme", "Dev 1")] == "queued"  # stays in KIRA's manual queue


def test_crash_in_form_keeps_job_queued_and_run_continues(monkeypatch):
    kira = FakeKira()
    log = []
    applier, submitted = make(monkeypatch, kira, submit_ok=RuntimeError("boom"), log=log)
    applier.offer([job(1), job(2)])
    assert len(submitted) == 2 and applier.manual == 2 and applier.applied == 0
    assert kira.state[("Acme", "Dev 1")] == "queued"
    assert any("check manually" in m for m in log)


def test_job_already_handled_in_kira_is_skipped(monkeypatch):
    kira = FakeKira()
    kira.state[("Acme", "Dev 1")] = "applied"
    applier, submitted = make(monkeypatch, kira)
    applier.offer([job(1), job(2)])
    assert submitted == [f"{GH}2"]


def test_backlog_uses_the_leftover_budget(monkeypatch):
    kira = FakeKira({"left": 2, "backlog": [{"title": "Old A", "company": "Beta", "apply_link": "https://jobs.lever.co/beta/1", "match_pct": 88},
                                            {"title": "Old B", "company": "Beta", "apply_link": "https://jobs.lever.co/beta/2", "match_pct": 80}]})
    applier, submitted = make(monkeypatch, kira)
    applier.offer([job(1)])  # new job first: it takes one of the two slots
    applier.backlog()
    assert submitted == [f"{GH}1", "https://jobs.lever.co/beta/1"]


def test_close_removes_the_temp_resume(monkeypatch):
    applier, _ = make(monkeypatch, FakeKira())
    resume = applier.resume
    assert resume.is_file()
    applier.close()
    assert not resume.exists()


# ------------------------------------------------------------------ logged-in sites (Naukri ...)
NK = "https://www.naukri.com/job-listings-dev-"


def make_sites(monkeypatch, kira, submit):
    """Like make(), but the plan lists a saved Naukri login and the browser/form calls are faked."""
    state = '{"cookies":[{"name":"a"}],"origins":[]}'
    orig = kira.__call__

    def call(path, body=None, timeout=20):
        if path.startswith("/ingest/job-session") and body is None:
            return {"state": state}
        if path == "/ingest/job-session":
            kira.calls.append(("session", body))
            return {"ok": True}
        return orig(path, body, timeout)

    monkeypatch.setenv("KIRA_URL", "https://kira.example")
    monkeypatch.setenv("INGEST_KEY", "k" * 20)
    monkeypatch.setattr(auto_apply, "_call", call)
    monkeypatch.setattr(auto_apply, "_submit_logged_in", submit)
    contexts = []

    class Ctx:
        def __init__(self, storage_state=None):
            contexts.append(storage_state)

        def new_page(self):
            return object()

        def close(self):
            pass

    class Browser:
        def new_context(self, storage_state=None):
            return Ctx(storage_state)

        def close(self):
            pass

    monkeypatch.setattr(auto_apply.AutoApplier, "_browser_or_none", lambda self: Browser())
    return auto_apply.AutoApplier.start(lambda m: None), contexts


def test_logged_in_site_job_uses_saved_login_and_is_applied(monkeypatch):
    kira = FakeKira({"sites": ["naukri"]})
    seen = []
    applier, contexts = make_sites(monkeypatch, kira, lambda page, url: seen.append(url) or True)
    applier.offer([job(1, link=f"{NK}1"), job(2, link="https://www.linkedin.com/jobs/view/2")])
    assert seen == [f"{NK}1"] and applier.applied == 1
    assert contexts and contexts[0].endswith("naukri.json")
    assert kira.state[("Acme", "Dev 1")] == "applied" and ("Acme", "Dev 2") not in kira.state


def test_expired_login_stops_that_site_and_tells_kira(monkeypatch):
    kira = FakeKira({"sites": ["naukri"]})

    def expired(page, url):
        raise auto_apply.SessionExpired

    applier, _ = make_sites(monkeypatch, kira, expired)
    applier.offer([job(1, link=f"{NK}1"), job(2, link=f"{NK}2")])
    assert ("session", {"site": "naukri", "expired": True}) in kira.calls
    assert applier.applied == 0 and "naukri" not in applier.sessions
    assert kira.state[("Acme", "Dev 1")] == "queued"
    assert ("Acme", "Dev 2") not in kira.state, "second job never tried once the login is known dead"


def test_without_saved_login_naukri_jobs_are_left_alone(monkeypatch):
    kira = FakeKira()
    applier, _ = make(monkeypatch, kira)
    applier.offer([job(1, link=f"{NK}1")])
    assert kira.calls == []


def _serve(html):
    return lambda route, request=None: route.fulfill(content_type="text/html", body=f"<html><body>{html}</body></html>")


def test_logged_in_flow_on_a_real_page(monkeypatch):
    """Real Chromium: one-click apply confirms, a questionnaire is never guessed, a login page raises SessionExpired."""
    from playwright.sync_api import sync_playwright
    pages = {
        "/ok": "<button onclick=\"document.body.innerHTML='<p>Applied successfully</p>'\">Apply</button>",
        "/ask": "<button onclick=\"document.body.innerHTML='<p>Answer: expected salary?</p><input>'\">Apply</button>",
        "/company": "<a href='https://x.test'>Apply on company site</a>",
        "/login": "<input type=password>",
    }
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context()
        results = {}
        for name, html in pages.items():
            ctx.route(f"https://www.naukri.com/{name[1:]}", _serve(html))
            page = ctx.new_page()
            try:
                results[name] = auto_apply._submit_logged_in(page, f"https://www.naukri.com/{name[1:]}")
            except auto_apply.SessionExpired:
                results[name] = "expired"
            page.close()
        b.close()
    assert results == {"/ok": True, "/ask": False, "/company": False, "/login": "expired"}


# ------------------------------------------------------------------ the run's result (dashboard + Telegram)
def test_close_reports_every_job_with_its_outcome(monkeypatch):
    kira = FakeKira()
    applier, _ = make(monkeypatch, kira)
    ok = iter([True, False])
    monkeypatch.setattr(auto_apply, "_submit", lambda page, url, who, resume: next(ok))
    applier.offer([job(1, 95), job(2, 80)])
    applier.close()
    (rep,) = kira.reports
    assert (rep["applied"], rep["manual"], rep["error"], rep["found"], rep["manual_run"]) == (1, 1, 0, 2, False)
    assert [(i["title"], i["outcome"], i["match"]) for i in rep["items"]] == [("Dev 1", "applied", 95), ("Dev 2", "manual", 80)]
    assert rep["items"][1]["note"] and not rep["items"][0]["note"]


def test_a_crash_is_reported_as_error_and_a_quiet_scheduled_run_sends_nothing(monkeypatch):
    kira = FakeKira()
    applier, _ = make(monkeypatch, kira, submit_ok=RuntimeError("boom"))
    applier.offer([job(1)])
    applier.close()
    assert kira.reports[0]["error"] == 1 and kira.reports[0]["applied"] == 0 and "RuntimeError" in kira.reports[0]["items"][0]["note"]
    quiet = FakeKira()
    applier, _ = make(monkeypatch, quiet)
    applier.offer([job(1, 10)])  # below the minimum match: nothing is tried
    applier.close()
    assert quiet.reports == []


def test_a_pressed_run_always_answers_even_when_nothing_fits_or_it_cannot_start(monkeypatch):
    kira = FakeKira({"now": True, "enabled": True})
    applier, _ = make(monkeypatch, kira)
    applier.offer([job(1, 10)])
    applier.close()
    assert kira.reports == [{"manual_run": True, "applied": 0, "manual": 0, "error": 0, "found": 0, "reason": "", "items": []}]
    for plan, resume, word in (({"now": True, "left": 0, "limit": 5}, True, "limit"), ({"now": True}, False, "resume")):
        k = FakeKira(plan, resume=resume)
        applier, _ = make(monkeypatch, k)
        assert applier is None and k.reports[0]["manual_run"] is True and word in k.reports[0]["reason"]
    off = FakeKira({"enabled": False, "left": 0})  # a scheduled run that cannot start stays quiet
    make(monkeypatch, off)
    assert off.reports == []


def test_reason_when_the_daily_budget_runs_out_and_a_failing_report_never_breaks_the_run(monkeypatch):
    kira = FakeKira({"left": 1})
    applier, _ = make(monkeypatch, kira)
    applier.offer([job(1, 90), job(2, 85)])
    applier.close()
    assert "limit" in kira.reports[0]["reason"] and kira.reports[0]["applied"] == 1

    def boom(path, body=None, timeout=20):
        raise OSError("offline")
    monkeypatch.setattr(auto_apply, "_call", boom)
    auto_apply._report({"applied": 1})  # must not raise


# ------------------------------------------------------------------ v5.21: known fields, reasons, test run
def test_known_fields_are_filled_and_yes_no_questions_are_not_guessed():
    from playwright.sync_api import sync_playwright
    html = ("<form><label for=a>LinkedIn profile</label><input id=a><label for=b>Expected CTC</label><input id=b>"
            "<label for=c>Notice period</label><input id=c><label for=d>Are you legally authorized to work?</label><input id=d required></form>")
    who = {"linkedin": "https://linkedin.com/in/d", "expected_ctc": "18 LPA", "notice_period": "30 days"}
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        page = b.new_page()
        page.set_content(html)
        done = auto_apply._fill_known(page, who)
        values = {i: page.input_value(f"#{i}") for i in "abcd"}
        ask = auto_apply._unanswered(page)
        b.close()
    assert sorted(done) == ["expected_ctc", "linkedin", "notice_period"]
    assert values == {"a": "https://linkedin.com/in/d", "b": "18 LPA", "c": "30 days", "d": ""}
    assert "authorized" in ask


def test_test_run_never_submits_or_touches_kira_status(monkeypatch):
    kira = FakeKira({"dry": True, "now": True})
    applier, _ = make(monkeypatch, kira)
    monkeypatch.setattr(auto_apply, "_submit", lambda page, url, who, resume: (auto_apply.LAST.update(note="TEST: form poora bhar gaya"), False)[1])
    assert applier.dry and applier.who["dry"] is True
    applier.offer([job(1, 90)])
    applier.close()
    assert kira.calls == [] and kira.state == {}, "no claim, no status change"
    (rep,) = kira.reports
    assert rep["dry"] is True and rep["applied"] == 0 and rep["items"][0]["note"].startswith("TEST")


def test_dry_run_still_starts_when_the_daily_limit_is_used(monkeypatch):
    applier, _ = make(monkeypatch, FakeKira({"dry": True, "now": True, "left": 0}))
    assert applier is not None and applier.dry
