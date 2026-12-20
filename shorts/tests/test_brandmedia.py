import os
import shutil
from pathlib import Path

import pytest

from brandmedia import content, fallback, kira, render

PILLARS = {"website", "marketing", "brand", "marketplace", "shop", "story"}


def test_fallback_banks_cover_every_pillar():
    assert set(fallback.PHOTOS) == PILLARS and set(fallback.REELS) == PILLARS
    for r in fallback.REELS.values():
        assert len(r["scenes"]) >= 4 and all(s["screen"] and s["voice"] for s in r["scenes"])


def test_content_falls_back_when_the_model_is_down(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("offline")
    monkeypatch.setattr(content, "generate_json", boom, raising=False)
    b = {"kind": "image", "pillar": "brand", "title": "Brand building", "angle": "", "refs": {}, "n": 0}
    c = content.photo(b, "Scaleara", [], 0)
    assert c["note"] and c.get("layout")
    r = content.reel({**b, "kind": "video"}, "Scaleara", [], 0)
    assert len(r["scenes"]) >= 4 and r["note"]


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg + chromium")
def test_photo_and_reel_render(tmp_path, monkeypatch):
    monkeypatch.setenv("BRAND_TEST_SILENT", "1")
    from brandmedia.reel import make_reel
    c = fallback.PHOTOS["website"][0]
    out = tmp_path / "a.jpg"
    render.screenshot_many([(render.card_html(c, "Website"), out, 1080, 1350, "jpeg")])
    assert out.read_bytes()[:2] == b"\xff\xd8"
    v = make_reel(fallback.REELS["story"]["scenes"][:2], tmp_path / "r.mp4", tmp_path / "w")
    assert 0 < v.stat().st_size < 18_000_000


def test_kira_url_is_reduced_to_origin(monkeypatch):
    monkeypatch.setenv("KIRA_URL", "https://kira.example.workers.dev/some/path?x=1")
    assert kira._base() == "https://kira.example.workers.dev"
