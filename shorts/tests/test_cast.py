"""Cast, backdrops and per-scene pictures: offline, no browser."""
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import cast, images, script_writer  # noqa: E402

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"


def _js(name):
    return (TEMPLATES / name).read_text(encoding="utf-8")


def test_character_ids_emotions_and_poses_match_the_drawing_code():
    js = _js("characters.js")
    assert set(re.findall(r"^\s{4}(\w+):\s*\{ kind:", js, re.M)) == set(cast.CHARACTERS)
    emo_block = js[js.index("const EMO = {"):js.index("const EMOTIONS")]
    assert set(re.findall(r"^\s{4}(\w+):\s*\{ eye:", emo_block, re.M)) == set(cast.EMOTIONS)
    poses = re.search(r"const POSES = \[(.*?)\]", js).group(1)
    assert set(re.findall(r'"(\w+)"', poses)) == set(cast.POSES)


def test_backdrop_names_match_the_drawing_code():
    js = _js("backdrops.js")
    themes = js[js.index("const THEMES = {"):]
    assert set(re.findall(r"^    (\w+)\(t\) \{", themes, re.M)) == set(cast.BACKDROPS)
    assert set(cast.BACKDROP_WORDS) == set(cast.BACKDROPS)


def test_short_keywords_need_whole_words():
    assert cast.infer_backdrop("Sunday we start again, air") == "city"  # fallback, not "ai"/"sun"
    assert cast.infer_backdrop("AI code bug in the server") == "tech"
    assert cast.infer_backdrop("Infinity stones across the universe") == "space"
    assert cast.infer_backdrop("एक बड़ा राज़ और तिजोरी") == "vault"


def test_clean_cast_keeps_only_drawable_values():
    assert cast.clean_cast({"character": " Spark ", "emotion": "furious", "pose": "point up", "backdrop": "mars"}) == {"character": "spark", "pose": "point_up"}
    assert cast.clean_cast("junk") == {}


def test_assign_gives_every_scene_a_complete_cast_and_respects_the_writer():
    scenes = [
        {"type": "title_card", "narration": "n", "visual": {"title": "Space secret"}, "beats": []},
        {"type": "text_point", "narration": "n", "visual": {"text": "x"}, "beats": [], "cast": {"character": "shade", "backdrop": "vault"}},
        {"type": "comparison", "narration": "n", "visual": {}, "beats": []},
        {"type": "outro_card", "narration": "n", "visual": {}, "beats": []},
    ]
    out = cast.assign(scenes)
    for s in out:
        c = s["cast"]
        assert c["character"] in cast.CHARACTERS and c["emotion"] in cast.EMOTIONS and c["pose"] in cast.POSES and c["backdrop"] in cast.BACKDROPS
    assert out[0]["cast"]["character"] == "vee" and out[0]["cast"]["backdrop"] == "space"
    assert out[1]["cast"]["character"] == "shade" and out[1]["cast"]["backdrop"] == "vault"
    assert out[2]["cast"]["second"] in cast.CHARACTERS and out[2]["cast"]["second"] != out[2]["cast"]["character"]
    assert out[3]["cast"]["character"] == "vee"


def test_script_writer_keeps_clean_cast_and_english_image_fields():
    def sc(n, **kw):
        return {"type": "text_point", "narration": f"Point {n}", "visual": {"text": f"T{n}"}, **kw}

    data = {"title": "t", "description": "d", "tags": [], "scenes": [
        sc(1, character="Spark", emotion="nope", backdrop="storm", image_query="thunder storm clouds", art="A lightning city at night"),
        sc(2, image_query="बिजली", art="x" * 500), sc(3)]}
    out = script_writer.normalize_script(data)["scenes"]
    assert out[0]["cast"] == {"character": "spark", "backdrop": "storm"} and out[0]["image_query"] == "thunder storm clouds"
    assert "image_query" not in out[1] and len(out[1]["art"]) == 240  # Hindi query dropped, long art line cut
    assert "cast" not in out[2]


def test_images_use_the_scenes_own_query_and_never_block(monkeypatch, tmp_path):
    asked = []

    def fake_commons(q):
        asked.append(q)
        return (b"\xff\xd8jpeg", "Someone (CC BY 4.0) https://x") if "storm" in q else None

    def no_ai(*a, **k):
        raise RuntimeError("offline")

    monkeypatch.undo()  # conftest replaces add_images with a stub: use the real one
    monkeypatch.setattr(images, "_commons", fake_commons)
    monkeypatch.setattr(images, "_ai", no_ai)
    monkeypatch.setattr(images.llm, "generate_json", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no planning call needed")))
    scenes = [{"type": "text_point", "narration": "a", "image_query": "thunder storm"},
              {"type": "code_snippet", "narration": "b", "image_query": "storm"},
              {"type": "text_point", "narration": "c", "image_query": "unfindable thing", "art": "an ai picture"}]
    credits = images.add_images(scenes, tmp_path, "key")
    assert scenes[0]["image_path"].endswith(".jpg") and Path(scenes[0]["image_path"]).read_bytes().startswith(b"\xff\xd8")
    assert "image_path" not in scenes[1]  # code stays readable on the animated backdrop
    assert "image_path" not in scenes[2] and credits == ["Someone (CC BY 4.0) https://x"]
    assert "unfindable thing" in asked
