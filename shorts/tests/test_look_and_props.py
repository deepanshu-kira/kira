"""v5.21 reel characters: props in the hand, finer look from the script's words, vowel lip-sync, one real browser frame."""
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import cast, characters  # noqa: E402

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
JS = (TEMPLATES / "characters.js").read_text(encoding="utf-8")


def _list(name):
    block = re.search(rf"{name}: \[(.*?)\]", JS, re.S).group(1)
    return tuple(re.findall(r'"(\w+)"', block))


def test_props_match_the_drawing_code():
    props = re.search(r"const PROPS = \[(.*?)\]", JS).group(1)
    assert set(re.findall(r'"(\w+)"', props)) == set(cast.PROPS) == set(cast.PROP_WORDS)
    for p in cast.PROPS:
        assert f'case "{p}"' in JS, f"{p} has no drawing"


def test_every_look_option_is_drawn_and_lists_match():
    for key, py in (("hairStyle", characters.HAIR_STYLES), ("beard", characters.BEARDS), ("headgear", characters.HEADGEAR), ("outfit", characters.OUTFITS),
                    ("age", characters.AGES), ("build", characters.BUILDS), ("accessory", characters.ACCESSORIES), ("mark", characters.MARKS)):
        assert _list(key) == py, key
    for word in ("crown", "turban", "cap", "hat", "headband"):
        assert f'hg === "{word}"' in JS
    for word in ("stubble", "mustache", "goatee", "full"):
        assert f'b === "{word}"' in JS
    assert 'c.outfit === "robe"' in JS and 'c.outfit === "coat"' in JS and 'c.age === "old"' in JS and 'c.age === "kid"' in JS


def test_prop_comes_from_what_the_hands_do_then_from_the_words():
    assert cast.infer_prop({"action": "holds a glowing phone", "narration": "Ye paisa hai"}) == "phone"
    assert cast.infer_prop({"narration": "इसमें बहुत पैसा लगता है"}) == "coin"
    assert cast.infer_prop({"narration": "Ek chhota sa idea sab badal deta hai"}) == "bulb"
    assert cast.infer_prop({"narration": "Aaj ka din bahut accha hai"}) == ""
    assert cast.infer_prop({"narration": "Air quality is bad"}) == "", "short words need a whole word"


def test_assign_gives_a_prop_and_a_free_hand_to_hold_it():
    scenes = [{"type": "text_point", "narration": "Tumhara phone sab sunta hai", "visual": {"text": "x"}}, {"type": "stat_card", "narration": "Paisa 90 percent", "visual": {"stat": "90%", "label": "paisa"}}]
    cast.assign(scenes)
    assert scenes[0]["cast"]["prop"] == "phone" and scenes[0]["cast"]["pose"] == "hold"
    assert "prop" not in scenes[1]["cast"], "cards keep both hands free"
    assert cast.clean_cast({"prop": "Trophy"})["prop"] == "trophy" and "prop" not in cast.clean_cast({"prop": "bomb"})
    lone = [{"type": "text_point", "narration": "Kuch nahi", "visual": {"text": "x"}, "cast": {"pose": "hold"}}]
    cast.assign(lone)
    assert lone[0]["cast"]["pose"] == "explain", "a hold pose without a prop becomes an explaining gesture"


def test_look_is_read_from_the_description():
    assert characters.infer_look("a wise old king with a long white beard, golden crown and a flowing robe") == {"headgear": "crown", "beard": "full", "outfit": "robe", "age": "old"}
    assert characters.infer_look("a farmer with a turban and a big moustache") == {"headgear": "turban", "beard": "mustache"}
    st = characters.clean_style({}, "spark", "sci", "A scientist with glasses wearing a lab coat")
    assert st["outfit"] == "coat" and st["glasses"] is True
    assert characters.infer_look("Aaj ka din") == {}


def test_models_explicit_choice_wins_and_bad_values_are_dropped():
    st = characters.clean_style({"beard": "full", "headgear": "turban", "hat": "#FF7A2F", "age": "ancient", "outfit": "spacesuit"}, "spark", "x", "a young man with a crown")
    assert st["beard"] == "full" and st["headgear"] == "turban" and st["hat"] == "#ff7a2f"
    assert st["age"] == "young", "ancient is not allowed: the description's word decides"
    assert st["outfit"] == "suit", "unknown values fall back to the default"
    plain = characters.clean_style({}, "spark", "plain", "")
    assert plain["beard"] == "none" and plain["headgear"] == "none" and plain["hat"] is None


def test_scene_lipsync_and_nod_code_present():
    html = (TEMPLATES / "scene.html").read_text(encoding="utf-8")
    for needle in ("function vowelsOf", "function mouthAt", "function nodAt", "shape: mm.shape", "prop: cast.prop", "TONE_ENERGY"):
        assert needle in html, needle


def test_every_pose_prop_and_look_draws_in_a_real_frame():
    sync = pytest.importorskip("playwright.sync_api")
    custom = {"skin": "#c68642", "hair": "#d8d8e8", "hairStyle": "long", "suit": "#7b1e3a", "suit2": "#5a1230", "trim": "#ffd93d", "boots": "#222222", "cape": None, "mask": None, "emblem": "star",
              "eyes": "normal", "brow": "#d8d8e8", "glasses": True, "beard": "full", "headgear": "crown", "outfit": "robe", "age": "old", "build": "broad", "accessory": "necklace", "mark": "scar"}
    with sync.sync_playwright() as pw:
        try:
            b = pw.chromium.launch()
        except Exception:  # noqa: BLE001
            pytest.skip("no browser here")
        p = b.new_page()
        errs: list[str] = []
        p.on("pageerror", lambda e: errs.append(str(e)))
        p.set_content("<html><body></body></html>")
        p.add_script_tag(path=str(TEMPLATES / "characters.js"))
        out = p.evaluate("""([ids, poses, emos, props, custom]) => { let n = 0, bad = [];
            for (const id of ids) for (const pose of poses) for (const prop of props.concat([""])) {
              const svg = drawCharacter(id, 1.7, { pose, prop, emotion: emos[n % emos.length], mouth: (n % 5) / 4, shape: ((n % 3) - 1), uid: n, energy: 0.8, nod: 4, custom: id === "king" ? custom : undefined });
              if (!svg.startsWith("<svg") || svg.includes("NaN") || svg.includes("undefined")) bad.push([id, pose, prop]); n++; }
            return { n, bad }; }""", [["vee", "spark", "shade", "pixel", "king"], list(cast.POSES), list(cast.EMOTIONS), list(cast.PROPS), custom])
        b.close()
    assert not errs, errs
    assert out["bad"] == [] and out["n"] > 500
