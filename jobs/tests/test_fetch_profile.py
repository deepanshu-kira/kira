import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_profile as fp


class Resp:
    def __init__(self, d): self.d = d
    def read(self): return json.dumps(self.d).encode()


def run(monkeypatch, tmp_path, kira=None, secret="", env=True):
    monkeypatch.setattr(fp, "TARGET", tmp_path / "input" / "search_profile.txt")
    for k in ("KIRA_URL", "INGEST_KEY", "JOB_SEARCH_PROFILE"):
        monkeypatch.delenv(k, raising=False)
    if env:
        monkeypatch.setenv("KIRA_URL", "https://k.example"); monkeypatch.setenv("INGEST_KEY", "x" * 20)
    if secret: monkeypatch.setenv("JOB_SEARCH_PROFILE", secret)
    def fake(req, timeout=0):
        if kira is None: raise OSError("down")
        return Resp(kira)
    monkeypatch.setattr(fp.urllib.request, "urlopen", fake)
    return fp.main()


def test_uses_kira_profile(monkeypatch, tmp_path):
    assert run(monkeypatch, tmp_path, kira={"ready": True, "search_profile": "roles: A\nlocations: B"}, secret="roles: S") == 0
    assert "roles: A" in fp.TARGET.read_text()


def test_not_ready_falls_back_to_secret(monkeypatch, tmp_path):
    assert run(monkeypatch, tmp_path, kira={"ready": False}, secret="roles: S") == 0
    assert fp.TARGET.read_text().startswith("roles: S")


def test_kira_down_uses_secret(monkeypatch, tmp_path):
    assert run(monkeypatch, tmp_path, kira=None, secret="roles: S") == 0


def test_neither_fails(monkeypatch, tmp_path):
    assert run(monkeypatch, tmp_path, kira={"ready": False}) == 1
    assert run(monkeypatch, tmp_path, env=False) == 1


def test_mainframe_titles_pass_the_role_filter_for_mainframe_skills():
    import job_utils
    from profile import Profile
    p = Profile(roles=["Backend Engineer", "Software Developer"], locations=["Noida"], skills=["JAVA", "COBOL", "MAINFRAME", "JCL", "DB2"])
    assert job_utils.role_matches("Mainframe Developer Noida", p, title="Mainframe Developer")
    assert job_utils.role_matches("x", p, title="COBOL Programmer")
    assert not job_utils.role_matches("x", p, title="Marketing Manager")


def test_kira_url_is_cleaned(monkeypatch):
    import kira_http
    for raw in ("kira.x.workers.dev/dashboard", "https://kira.x.workers.dev/", " https://kira.x.workers.dev/dashboard "):
        monkeypatch.setenv("KIRA_URL", raw)
        assert kira_http.base_url() == ("https://kira.x.workers.dev")
