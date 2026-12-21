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


# ---- one-take voice (brandmedia/voice.py): a synthetic clip stands in for the Gemini voice ----
LINES = ["राजू भैया की दुकान बहुत अच्छी थी, लेकिन ग्राहक रोज़ कम होते जा रहे थे।",
         "एक दिन उन्होंने फोन में अपनी दुकान ढूँढी, और वहाँ कुछ भी नहीं मिला।",
         "आरा ने समझाया, एक छोटी सी वेबसाइट और व्हाट्सऐप बटन से ग्राहक सीधे बात कर सकते हैं।",
         "अब लोग फोन पर दुकान ढूँढते हैं, और राजू भैया को कॉल आने लगे।",
         "आपकी दुकान भी ऑनलाइन दिखनी चाहिए। स्केल आरा को व्हाट्सऐप करें।"]


def _fake_take(path, lines=LINES, sentence_gap=0.55, comma_gap=0.22):
    import math
    import struct
    import wave
    sr, pcm = 24000, [0] * 7200
    for ln in lines:
        ws = ln.split()
        for k, w in enumerate(ws):
            n = int(sr * (0.12 + 0.03 * len(w)))
            pcm += [int(9000 * math.sin(2 * math.pi * 220 * i / sr)) for i in range(n)]
            if w.endswith("।") and k < len(ws) - 1:
                pcm += [0] * int(sr * sentence_gap)
            elif w.endswith(","):
                pcm += [0] * int(sr * comma_gap)
            elif k < len(ws) - 1:
                pcm += [0] * int(sr * 0.04)
        pcm += [0] * int(sr * sentence_gap)
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1), f.setsampwidth(2), f.setframerate(sr)
        f.writeframes(struct.pack("<%dh" % len(pcm), *pcm))
    return len(pcm) / sr


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_one_take_is_cut_into_the_scenes(tmp_path, monkeypatch):
    from engine import tts
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.delenv("BRAND_TEST_SILENT", raising=False)
    calls = []
    monkeypatch.setattr(tts, "_gemini", lambda text, path, key, **k: calls.append(text) or _fake_take(path))
    items = [{"narration": ln, "voice": ln, "emotion": "neutral", "last": i == len(LINES) - 1} for i, ln in enumerate(LINES)]
    assert reel_mod.make_voice(items, tmp_path, "story") == "gemini-take"
    assert len(calls) == 1 and all(ln.split()[0] in calls[0] for ln in LINES)  # the WHOLE script went to the voice in one call
    assert all(0.8 < it["duration_seconds"] < 8 and it["words"] for it in items)
    assert all(it["audio_path"].endswith(".wav") for it in items)


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_a_cut_that_cannot_be_trusted_falls_back_to_one_call_per_scene(tmp_path, monkeypatch):
    from engine import tts
    from brandmedia import voice
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.delenv("BRAND_TEST_SILENT", raising=False)
    monkeypatch.setattr(tts, "_gemini", lambda text, path, key, **k: _fake_take(path, lines=LINES[:2]))  # fewer pauses than line breaks needed
    seen = {}
    def fake_narrate(**k):
        seen["scenes"] = len(k["scenes"])
        for it in k["scenes"]:
            _fake_take(tmp_path / "one.wav", lines=[it["narration"]])
            it.update(audio_path=str(tmp_path / "one.wav"), duration_seconds=4.0, words=[])
        return "gemini"
    monkeypatch.setattr(tts, "narrate", fake_narrate)
    items = [{"narration": ln, "voice": ln, "emotion": "neutral", "last": i == len(LINES) - 1} for i, ln in enumerate(LINES)]
    assert reel_mod.make_voice(items, tmp_path, "tips") == "gemini" and seen["scenes"] == 5
    with pytest.raises(voice.SplitFailed):
        voice.split_take(tmp_path / "take.raw.wav", LINES, tmp_path)


def test_reels_are_brisk():
    assert reel_mod.GAP <= 0.06 and reel_mod.MIN_SCENE <= 1.6
    s = reel_mod._settings()
    assert 1.0 <= float(s["reel_voice_speed"]) <= 1.08 and float(s["reel_pause_cap"]) <= 0.22 and 2.5 <= float(s["reel_target_wps"]) <= 2.8
