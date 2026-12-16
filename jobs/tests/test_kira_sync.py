"""Offline test for the KIRA job push. Run: cd jobs && python -m pytest -q"""

import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import kira_sync  # noqa: E402
from job_utils import JobRecord  # noqa: E402


def job(i, **kw):
    return JobRecord(title=f"Dev {i}", company="Acme Pvt Ltd", location="Noida", apply_link=f"https://x.test/{i}", source="Naukri",
                     match_pct=80, skills_matched="C#", description="d" * 900, posted_date=datetime(2026, 12, 16, 9, 0), **kw)


def test_noop_without_config(monkeypatch):
    monkeypatch.delenv("KIRA_URL", raising=False)
    monkeypatch.delenv("INGEST_KEY", raising=False)
    assert kira_sync.push({"Naukri": [job(1)]}) == (0, "KIRA sync skipped (KIRA_URL / INGEST_KEY not set)")


def test_sends_in_batches_with_key_and_trims_description(monkeypatch):
    monkeypatch.setenv("KIRA_URL", "https://kira.example/")
    monkeypatch.setenv("INGEST_KEY", "k" * 20)
    bodies = []

    class Resp:
        def read(self):
            return b"{}"

    def fake_open(req, timeout):
        assert req.full_url == "https://kira.example/ingest/jobs" and req.get_header("X-ingest-key") == "k" * 20
        bodies.append(json.loads(req.data))
        return Resp()

    monkeypatch.setattr(kira_sync.urllib.request, "urlopen", fake_open)
    sent, note = kira_sync.push({"Naukri": [job(i) for i in range(45)], "Remote": [job(99)]})
    assert sent == 46 and "sent 46" in note
    assert [len(b["jobs"]) for b in bodies] == [40, 6]
    first = bodies[0]["jobs"][0]
    assert len(first["description"]) == 600 and first["match_pct"] == 80 and first["apply_link"] == "https://x.test/0"


def test_failure_reports_partial_progress_and_does_not_raise(monkeypatch):
    monkeypatch.setenv("KIRA_URL", "https://kira.example")
    monkeypatch.setenv("INGEST_KEY", "k" * 20)
    monkeypatch.setattr(kira_sync.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError("down")))
    sent, note = kira_sync.push({"Naukri": [job(1)]})
    assert sent == 0 and "stopped" in note
