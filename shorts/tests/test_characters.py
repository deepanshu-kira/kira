"""The character layer: created, described, saved and reused. Offline (the casting call is faked)."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import cast, characters, llm, scene_renderer, script_writer  # noqa: E402

REAL_MAKE_CAST = characters.make_cast  # conftest replaces characters.make_cast for every test: keep the real one
TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
NICHE = {"audience": "teens who love hero lore", "tone": "fun"}

ZIPPY = {
    "id": "zippy", "name": "Zippy", "hindi": "ज़िप्पी", "role": "a courier who delivers every rumour before it is checked", "personality": "quick, nosy, cheerful, talks too fast",
    "speech": "very short bursts, lots of 'suno suno'", "voice": "quick, bright and a little breathless", "voice_tone": ["excited", "playful", "nonsense"],
    "expressions": "eyes wide, grin stays on", "relations": "Vee's cheeky little helper", "catchphrase": "Suno suno!", "use_for": "rumours, news, quick facts", "avatar": "spark",
    "appearance": {"face": "round face with freckles", "build": "small and wiry", "hair": "messy green hair with goggles", "attire": "yellow delivery jacket with a lightning patch",
                   "ornaments": "silver wristband", "signature": "a glowing parcel", "colors": "yellow and green"},
    "style": {"skin": "#e0ac69", "hair": "#2e8b57", "suit": "#ffd400", "suit2": "#c9a000", "trim": "#ffffff", "boots": "#1b5e20", "cape": None, "mask": "none",
              "hair_style": "spiky", "emblem": "star", "eyes": "normal", "glasses": True},
}


def zippy(**change):
    rec = characters.clean_created({**ZIPPY, **change}, set(), "2026-12-19")
    assert rec
    return rec


def lib_with(*recs):
    return {"version": 1, "characters": list(recs)}


# ----------------------------------------------------------------------------- the drawing styles
def test_base_styles_equal_the_drawn_mascots():
    js = (TEMPLATES / "characters.js").read_text(encoding="utf-8")
    for name, style in characters.BASE_STYLES.items():
        line = next(l for l in js.splitlines() if re.match(rf"\s{{4}}{name}:\s*\{{ kind:", l))
        for key in ("skin", "hair", "suit", "suit2", "trim", "boots"):
            assert f'{key}: "{style[key]}"' in line, (name, key)
        assert f'emblem: "{style["emblem"]}"' in line and f'hairStyle: "{style["hairStyle"]}"' in line


def test_every_allowed_emblem_and_hair_style_is_drawn_by_the_template():
    js = (TEMPLATES / "characters.js").read_text(encoding="utf-8")
    for e in characters.EMBLEMS:
        assert f'"{e}"' in js
    for h in characters.HAIR_STYLES:
        assert h == "none" or f'"{h}"' in js


def test_clean_style_only_lets_through_drawable_values():
    st = characters.clean_style({"skin": "red", "suit": "#ABCDEF", "cape": "javascript:alert(1)", "hair_style": "mohawk", "emblem": "skull", "eyes": "laser", "glasses": "true"}, "pixel", "x")
    assert st["suit"] == "#abcdef" and re.match(r"^#[0-9a-f]{6}$", st["skin"]) and st["hairStyle"] in characters.HAIR_STYLES
    assert st["emblem"] in characters.EMBLEMS and st["eyes"] in characters.EYES and st["glasses"] is True and st["kind"] == "human"
    assert st["cape"] is None or re.match(r"^#[0-9a-f]{6}$", st["cape"])
    assert characters.clean_style({"mask": "none", "cape": None}, "spark", "x")["mask"] is None


def test_derived_style_is_complete_and_differs_by_name():
    a, b = characters.derived_style("zippy"), characters.derived_style("rocky")
    assert a["suit"] != b["suit"] and all(a[k] for k in characters.COLOR_KEYS)
    assert characters.clean_style(None, "spark", "zippy") == characters.clean_style({}, "spark", "zippy")


# ----------------------------------------------------------------------------- building a character
def test_clean_created_builds_a_full_record():
    r = zippy()
    assert r["kind"] == "created" and r["id"] == "zippy" and r["voice_tone"] == ["excited", "playful"] and r["style"]["suit"] == "#ffd400"
    assert "freckles" in r["look"] and r["appearances"] == 0 and r["catchphrase"] == "Suno suno!" and r["hindi"] == "ज़िप्पी"


@pytest.mark.parametrize("change", [
    {"name": "Batman"}, {"name": "Spider-Man"}, {"name": "ज़िप्पी"}, {"name": ""}, {"id": "vee"}, {"id": "king"}, {"role": "a spider-man style hero"},
    {"appearance": {"face": "round"}, "look": ""}, {"personality": ""},
])
def test_clean_created_rejects_unusable_characters(change):
    assert characters.clean_created({**ZIPPY, **change}, set(), "d") is None


def test_ordinary_words_are_fine_in_a_role_but_not_as_a_name():
    assert characters.clean_created({**ZIPPY, "role": "a courier who moves like a flash of light"}, set(), "d")
    assert characters.clean_created({**ZIPPY, "name": "Flash"}, set(), "d") is None


def test_a_taken_id_is_refused():
    assert characters.clean_created(ZIPPY, {"zippy"}, "d") is None


# ----------------------------------------------------------------------------- the casting call
def test_clean_plan_keeps_known_ids_opens_with_vee_and_limits_new_characters():
    lib = lib_with()
    plan = characters.clean_plan({"cast": [{"id": "pixel", "job": "finds the clue"}, {"id": "ghost", "job": "x"}, {"id": "vee", "job": "hosts"}], "new_characters": [ZIPPY, {**ZIPPY, "id": "b", "name": "Bee"}, {**ZIPPY, "id": "c", "name": "Cee"}]}, lib, "d", max_new=2)
    assert plan["ids"][0] == "vee" and "ghost" not in plan["ids"] and "zippy" in plan["ids"] and len(plan["ids"]) <= characters.MAX_CAST
    assert plan["jobs"]["pixel"] == "finds the clue" and [r["id"] for r in plan["new"]] == [r["id"] for r in plan["new"] if r["id"] in plan["ids"]]
    with pytest.raises(ValueError):
        characters.clean_plan("junk", lib, "d")


def test_make_cast_asks_the_model_and_returns_a_clean_plan(monkeypatch):
    seen = {}

    def gen(prompt, api_key=None, **kw):
        seen["p"] = prompt
        return {"cast": [{"id": "vee", "job": "opens"}, {"id": "zippy", "job": "spreads the rumour"}], "new_characters": [ZIPPY]}
    monkeypatch.setattr(llm, "generate_json", gen)
    plan = REAL_MAKE_CAST(topic="Fake news", angle="why rumours spread", niche_config=NICHE, lib=lib_with(), day="d", brief={"key_points": ["a", "b"]})
    assert plan["ids"] == ["vee", "zippy"] and plan["new"][0]["id"] == "zippy"
    assert "Fake news" in seen["p"] and "- pixel:" in seen["p"] and "{" not in seen["p"].replace('{"cast"', "").replace('"new_characters": []}', "")[:0]


def test_make_cast_never_blocks_a_short(monkeypatch):
    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: (_ for _ in ()).throw(llm.LLMError("down")))
    assert REAL_MAKE_CAST(topic="t", angle="a", niche_config=NICHE, lib=lib_with(), day="d") == {"ids": [], "jobs": {}, "new": []}


def test_the_roster_lists_mascots_then_saved_characters():
    r = characters.roster(lib_with(zippy()))
    assert r.index("- vee:") < r.index("- zippy:") and "Zippy" in r


# ----------------------------------------------------------------------------- saving and reusing
def test_library_round_trip_and_never_overwrites_a_saved_look(tmp_path):
    lib = characters.load(characters.path_in(tmp_path))
    assert lib["characters"] == []
    assert characters.add_created(lib, [zippy()]) == 1
    characters.save(characters.path_in(tmp_path), lib)
    again = characters.load(characters.path_in(tmp_path))
    assert again["characters"][0]["id"] == "zippy"
    assert characters.add_created(again, [zippy(**{"style": {"suit": "#000000"}})]) == 0 and again["characters"][0]["style"]["suit"] == "#ffd400"
    (tmp_path / "characters.json").write_text("{broken", encoding="utf-8")
    assert characters.load(characters.path_in(tmp_path))["characters"] == []


def test_a_library_that_is_full_drops_the_least_recently_used_first():
    chars = [{"id": f"c{i}", "name": f"Char{i}", "kind": "created", "style": {}, "first_seen": "2026-01-01", "last_used": f"2026-{i // 28 + 1:02d}-{i % 28 + 1:02d}", "appearances": i}
             for i in range(characters.MAX_CREATED + 5)]
    lib = {"characters": chars}
    characters.prune(lib)
    ids = {c["id"] for c in lib["characters"]}
    assert len(ids) == characters.MAX_CREATED and "c0" not in ids and f"c{characters.MAX_CREATED + 4}" in ids


def test_register_makes_saved_characters_known_to_the_writer_and_the_renderer():
    lib = lib_with(zippy())
    assert characters.register(lib) == ["zippy"] and "zippy" in cast.known_ids()
    assert cast.clean_cast({"character": "Zippy"}) == {"character": "zippy"}
    block = script_writer.cast_rule({"ids": ["vee", "zippy"], "jobs": {"zippy": "spreads the rumour"}})
    assert "Zippy" in block and "THIS SHORT'S CAST PLAN" in block and "spreads the rumour" in block and "quick, bright and a little breathless" in block and "Suno suno!" in block
    assert "Pixel" not in block  # only the cast chosen for this Short
    assert "Pixel" in script_writer.cast_rule() and "Zippy" in script_writer.cast_rule()
    cast.register_custom({})
    assert cast.clean_cast({"character": "zippy"}) == {}


def test_a_writer_that_picks_a_saved_character_keeps_it_through_assign():
    characters.register(lib_with(zippy()))
    scenes = [{"type": "text_point", "narration": "n", "visual": {"text": "x"}, "beats": [], "cast": {"character": "zippy", "emotion": "excited"}}]
    assert cast.assign(scenes)[0]["cast"]["character"] == "zippy"


def test_remember_use_counts_only_characters_really_on_screen():
    lib = lib_with(zippy(), zippy(id="rocky", name="Rocky"))
    script = {"scenes": [{"cast": {"character": "zippy"}}, {"cast": {"character": "vee", "second": "shade"}}]}
    assert characters.remember_use(lib, script, "Fake news", "2026-12-20") == ["zippy"]
    z = characters.find(lib, "zippy")
    assert z["appearances"] == 1 and z["last_used"] == "2026-12-20" and z["topics"] == ["Fake news"] and characters.find(lib, "rocky")["appearances"] == 0


def test_cast_sheet_describes_everyone_on_screen():
    lib = lib_with(zippy())
    out = characters.cast_sheet(lib, {"scenes": [{"cast": {"character": "zippy", "second": "shade"}}, {"cast": {"character": "vee"}}]})
    assert [c["id"] for c in out] == ["zippy", "shade", "vee"] and out[0]["kind"] == "created" and out[1]["kind"] == "mascot"


def test_the_renderer_gets_the_style_and_name_of_saved_characters_only():
    characters.register(lib_with(zippy()))
    p = scene_renderer._saved_cast_payload({"cast": {"character": "zippy", "second": "shade"}})
    assert list(p["styles"]) == ["zippy"] and p["names"] == {"zippy": "Zippy"} and p["styles"]["zippy"]["emblem"] == "star"
    assert scene_renderer._saved_cast_payload({"cast": {"character": "vee"}}) == {"styles": {}, "names": {}}


# ----------------------------------------------------------------------------- story characters
HANUMAN = {"id": "hanuman", "name": "Hanuman", "hindi": "हनुमान", "role": "the devoted messenger", "personality": "humble, fearless", "speech": "short, devoted", "expressions": "calm eyes",
           "relations": "servant of Ram", "appearance": {"face": "strong monkey-faced devotee", "hair": "golden fur"}, "look": "Strong monkey-faced devotee with golden fur, saffron cloth and a golden mace, calm devoted eyes"}
KING = {"id": "king", "name": "The King", "look": "A king in a golden crown and red robes with a grey beard", "role": "ruler", "personality": "proud"}
BIBLE = {"theme_key": "ramayan", "source": "Ramayan", "characters": [HANUMAN, KING]}


def test_a_story_person_is_saved_but_a_generic_role_is_not():
    lib = lib_with()
    assert characters.remember_bible(lib, BIBLE, "2026-12-19", "Sanjeevani") == {"new": 1, "seen": 0}
    assert [c["id"] for c in lib["characters"]] == ["hanuman"] and lib["characters"][0]["appearances"] == 1 and lib["characters"][0]["kind"] == "story"
    assert characters.remember_bible(lib, BIBLE, "2026-12-20", "Lanka") == {"new": 0, "seen": 1} and lib["characters"][0]["appearances"] == 2


def test_the_saved_look_wins_in_the_next_story():
    lib = lib_with()
    characters.remember_bible(lib, BIBLE, "d", "t")
    nxt = {"characters": [{**HANUMAN, "id": "hanumanji", "look": "A blue-skinned giant with a silver crown", "appearance": {"face": "blue"}, "personality": "arrogant"}]}
    assert characters.apply_to_bible(nxt, lib) == ["Hanuman"]
    c = nxt["characters"][0]
    assert c["id"] == "hanuman" and "golden fur" in c["look"] and c["personality"] == "humble, fearless"


def test_the_bible_writer_is_told_who_is_already_known():
    lib = lib_with()
    characters.remember_bible(lib, BIBLE, "2026-12-19", "x")
    block = characters.known_for_story(lib, {"story_theme": "ramayan"})
    assert "CHANNEL CHARACTER LIBRARY" in block and 'id "hanuman": Hanuman' in block and 'id "king"' not in block
    assert characters.known_for_story(lib_with(), None) == ""


def test_story_reference_pictures_are_shared_and_cleaned_up(tmp_path):
    lib = lib_with()
    characters.remember_bible(lib, BIBLE, "d", "t")
    assert characters.shareable_ids(BIBLE) == {"hanuman"}
    folder = tmp_path / characters.SHEET_DIR
    folder.mkdir()
    (folder / "hanuman.jpg").write_bytes(b"x" * 3000)
    (folder / "gone.jpg").write_bytes(b"x" * 3000)
    assert characters.prune_sheets(tmp_path, lib) == 1 and (folder / "hanuman.jpg").is_file() and not (folder / "gone.jpg").exists()


def test_make_sheets_reuses_a_saved_picture_instead_of_drawing_again(tmp_path, monkeypatch):
    from engine import story_art

    lib_dir = tmp_path / "lib"
    lib_dir.mkdir()
    (lib_dir / "hanuman.jpg").write_bytes(b"x" * 3000)
    calls = []
    monkeypatch.setattr(story_art, "_image_request", lambda *a, **k: calls.append(1) or b"")
    out = story_art.make_sheets({"characters": [HANUMAN], "art_style": ""}, tmp_path / "s", "k", library_dir=lib_dir, reuse={"hanuman"}, save={"hanuman"})
    assert out["hanuman"].is_file() and not calls
