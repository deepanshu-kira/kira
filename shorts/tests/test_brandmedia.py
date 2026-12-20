import os
import shutil
from pathlib import Path

import pytest

from brandmedia import content, fallback, kira, render, reel as reel_mod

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
    info = reel_mod.verify_mp4(v)  # H.264 + AAC, yuv420p, 1080x1920, decodes cleanly
    assert info["video"] == "h264" and info["audio"] == "aac"
    st = make_reel([dict(x) for x in fallback.STORIES["raju_board"]["scenes"][:3]], tmp_path / "s.mp4", tmp_path / "w2", fmt="story", tag="Kahani")
    assert reel_mod.verify_mp4(st)["seconds"] > 3


def test_kira_url_is_reduced_to_origin(monkeypatch):
    monkeypatch.setenv("KIRA_URL", "https://kira.example.workers.dev/some/path?x=1")
    assert kira._base() == "https://kira.example.workers.dev"


def test_logo_is_scale_plain_and_ara_italic():
    assert render.logo_html() == "Scale<i>Ara</i>"
    assert "font-style:italic" in render.CSS


def test_brand_is_spoken_as_two_words():
    assert "स्केल आरा" in reel_mod.spoken("स्केलियारा को व्हाट्सऐप करें")
    assert "ScaleAra" not in reel_mod.spoken("ScaleAra")


def test_stories_use_characters_and_tips_use_ara():
    for st in fallback.STORIES.values():
        assert {s["who"] for s in st["scenes"]} >= {"ara"} and any(s["who"] in ("raju", "meera") for s in st["scenes"])
        assert st["scenes"][-1]["who"] == "ara" and all(s["emotion"] in reel_mod.EMOTIONS for s in st["scenes"])
    items = reel_mod.prepare([{"screen": "a", "sub": "b", "voice": "x", "who": "raju"}, {"screen": "c", "sub": "d", "voice": "y", "who": "meera"}], "tips")
    assert [i["who"] for i in items] == ["ara", "ara"] and items[-1]["last"]


def test_format_choice(monkeypatch):
    b = {"pillar": "brand", "title": "t", "angle": "a", "refs": {}, "n": 0}
    assert content.pick_format({**b, "format": "story"}, 0, []) == "story"
    assert content.pick_format({**b, "format": "tips"}, 2, []) == "tips"
    assert content.pick_format(b, 2, []) == "story" and content.pick_format(b, 0, []) == "tips"
    monkeypatch.setattr(content.llm, "generate_json", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline")), raising=False)
    r = content.reel({**b, "kind": "video", "format": "story"}, "ScaleAra", [], 0)
    assert r["format"] == "story" and any(s["who"] in ("raju", "meera") for s in r["scenes"])


def test_character_file_has_every_id_and_emotion():
    src = (reel_mod.ROOT / "templates" / "biz_characters.js").read_text(encoding="utf-8")
    for w in reel_mod.WHO:
        assert w in src
    for e in reel_mod.EMOTIONS:
        assert e in src
