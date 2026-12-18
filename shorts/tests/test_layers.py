"""The script layers: voiceover (spoken words only), delivery, on-screen text, characters and scene building stay separate, offline."""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import beats, cast, llm, script_lint, script_writer, story_art, story_bible, story_script, tts, voiceover  # noqa: E402

REAL_GEMINI = tts._gemini  # conftest replaces tts._gemini for every test: keep the real one


def example():
    return script_writer.normalize_script(json.loads(script_writer.EXAMPLE_SCRIPT))


# ----------------------------------------------------------------------------- voiceover purity
def test_strip_directions_keeps_only_spoken_words():
    raw = "[pause] Narrator: ठंड में *excited* बैटरी (sigh) गिरती है 🔥 #Shorts https://x.co/a"
    assert voiceover.strip_directions(raw) == "ठंड में बैटरी गिरती है Shorts"
    assert voiceover.strip_directions("राजन (महाराज) सुनिए।") == "राजन (महाराज) सुनिए।"  # Devanagari in brackets is speech
    assert voiceover.strip_directions("On screen: SECRET! वह राज़ क्या था?") == "SECRET! वह राज़ क्या था?"


def test_leaks_names_what_does_not_belong():
    assert voiceover.leaks("[pause] वह आया") == ["direction"]
    assert "label" in voiceover.leaks("Narrator: वह आया")
    assert "screen_ref" in voiceover.leaks("scene 3 camera zoom")
    assert voiceover.leaks("ठंड में बैटरी क्यों गिरती है?") == []


def test_normalize_drops_directions_from_the_voiceover_in_both_shapes():
    layered = {"title": "t", "description": "d", "tags": [], "scenes": [
        {"type": "text_point", "voiceover": "[pause] Narrator: " + " ".join(["शब्द"] * 6), "screen": {"visual": {"text": "KEY"}}} for _ in range(3)]}
    flat = {"title": "t", "description": "d", "tags": [], "scenes": [{"type": "text_point", "narration": "*loud* " + " ".join(["शब्द"] * 6), "visual": {"text": "KEY"}} for _ in range(3)]}
    for data in (layered, flat):
        out = script_writer.normalize_script(data)
        assert all(s["narration"] == " ".join(["शब्द"] * 6) for s in out["scenes"])


def test_layers_do_not_mix_in_the_exported_files(tmp_path):
    script = example()
    paths = voiceover.export(script, tmp_path / "pack")
    spoken = Path(paths["voiceover.txt"]).read_text(encoding="utf-8")
    assert spoken.strip().split("\n\n") == [s["narration"] for s in script["scenes"]]
    for marker in ("SLOWER", "WHY?", "magnifier", "teal lab", "dramatic", "pixel"):  # on-screen text, stage and delivery never appear in the spoken script
        assert marker not in spoken
    onscreen = json.loads(Path(paths["onscreen.json"]).read_text(encoding="utf-8"))
    assert onscreen[1]["visual"]["text"] == "SLOWER REACTION" and "narration" not in onscreen[1]
    shots = json.loads(Path(paths["shotlist.json"]).read_text(encoding="utf-8"))
    assert shots[1]["action"].startswith("points a magnifier") and shots[1]["scene_brief"]["light"] == "teal lab"
    lines = json.loads(Path(paths["voiceover.json"]).read_text(encoding="utf-8"))["lines"]
    assert lines[1]["delivery"]["tone"] == "dramatic" and lines[1]["text"] == script["scenes"][1]["narration"]


# ----------------------------------------------------------------------------- delivery
def test_delivery_is_validated_and_emphasis_must_be_spoken_words():
    d = voiceover.clean_delivery({"tone": "Excited", "pace": "warp", "pause_after": "long", "emphasis": ["बैटरी", "नहीं-बोला", "बैटरी"]}, "ठंड में बैटरी गिरती है")
    assert d == {"tone": "excited", "pace": "fast", "pause_after": "long", "emphasis": ["बैटरी"], "inferred": False}
    assert voiceover.clean_delivery(None, "क्यों गिरती है?")["tone"] == "curious"
    assert voiceover.clean_delivery({"tone": "nonsense"}, "ठीक है", mood="mystery")["tone"] == "hushed"
    assert voiceover.clean_delivery(None, "ठीक है")["inferred"] is True


def test_delivery_note_goes_to_the_directors_notes_and_never_into_the_transcript(monkeypatch, tmp_path):
    scene = {"narration": "ठंड में बैटरी गिरती है " * 1, "delivery": {"tone": "hushed", "emphasis": ["बैटरी"]}}
    seen = []

    def fake_post(url, body, key, timeout):
        seen.append(body["contents"][0]["parts"][0]["text"])
        pcm = b"\x01\x00" * 24000 * 2
        return {"candidates": [{"content": {"parts": [{"inlineData": {"data": base64.b64encode(pcm).decode()}}]}}]}

    monkeypatch.setattr(llm, "_post", fake_post)
    style = tts.STYLE + " " + voiceover.delivery_note(scene)
    REAL_GEMINI(scene["narration"], tmp_path / "a.wav", "k", style=style)
    notes, transcript = seen[0].split("### TRANSCRIPT (speak this only)")
    assert "Lean on these words" in notes and "hushed" in notes
    assert transcript.strip() == tts.clean_for_speech(scene["narration"])


# ----------------------------------------------------------------------------- characters and scene building
def test_character_profiles_cover_every_character_and_reach_the_prompt():
    assert set(cast.PROFILES) == set(cast.CHARACTERS)
    block = script_writer.CAST_RULE
    for p in cast.PROFILES.values():
        assert p["name"] in block and p["personality"] in block
    assert "action" in block and "never the same pose" in block


def test_scene_brief_becomes_the_background_art_and_is_english_only():
    brief = cast.clean_brief({"setting": "a lab with a glowing disc", "light": "teal", "focus": "the disc", "time": "रात", "junk": "x"})
    assert "time" not in brief and "junk" not in brief
    art = cast.compose_art(brief)
    assert "a lab with a glowing disc" in art and "teal lighting" in art and "the disc" in art
    s = example()["scenes"][2]
    assert s["scene_brief"]["focus"] == "a battery icon covered in frost" and "frost" in s["art"]


def test_an_explicit_voice_tone_sets_the_characters_emotion_but_an_inferred_one_does_not():
    base = {"type": "text_point", "visual": {"text": "x"}, "narration": "कुछ नहीं"}
    a = {**base, "delivery": voiceover.clean_delivery({"tone": "sad"}, "कुछ नहीं")}
    b = {**base, "delivery": voiceover.clean_delivery(None, "कुछ नहीं")}
    cast.assign([a, b])
    assert a["cast"]["emotion"] == "sad" and b["cast"]["emotion"] == "neutral"
    c = {**base, "cast": {"emotion": "angry"}, "delivery": voiceover.clean_delivery({"tone": "sad"}, "x")}
    cast.assign([c])
    assert c["cast"]["emotion"] == "angry"  # the writer's explicit emotion still wins


def test_writer_shape_round_trips():
    s = example()
    assert script_writer.normalize_script(script_writer.to_writer_shape(s)) == s


# ----------------------------------------------------------------------------- lint
def test_the_format_sample_passes_its_own_checks():
    assert script_lint.lint(example()) == []


def test_lint_finds_the_mechanical_problems():
    s = example()
    s["scenes"][0]["narration"] = "नमस्ते दोस्तों " + " ".join(["शब्द"] * 14)
    s["scenes"][1]["narration"] = "बैटरी 20 प्रतिशत गिरती है [pause]"
    s["scenes"][2]["visual"]["text"] = "this is a whole sentence on a card"
    s["scenes"][4]["narration"] = "यह वीडियो यहीं खत्म होता है"
    codes = {i["code"] for i in script_lint.lint(s)}
    assert {"hook_long", "hook_filler", "digits", "card_is_subtitle", "no_cta"} <= codes
    # the direction in scene 2 never reaches lint through normalize, but a raw scene with one is reported
    s["scenes"][1]["narration"] = "[pause] बैटरी गिरती है"
    assert "voiceover_leak" in {i["code"] for i in script_lint.lint(s)}


def test_autofix_gives_the_opening_and_closing_to_vee():
    s = example()
    s["scenes"][0]["cast"]["character"] = "shade"
    s["scenes"][-1]["cast"]["character"] = "spark"
    s, done = script_lint.autofix(s)
    assert s["scenes"][0]["cast"]["character"] == s["scenes"][-1]["cast"]["character"] == "vee" and len(done) == 2


def test_beat_cue_snaps_to_the_nearest_spoken_word_and_keeps_a_gap():
    words = [{"text": "वाइब्रेनियम", "start": 1.0, "end": 1.6}, {"text": "से", "start": 1.6, "end": 1.8}, {"text": "बनी", "start": 1.9, "end": 2.2}]
    scene = {"type": "title_card", "duration_seconds": 3.0, "words": words, "beats": [{"text": "A", "cue": "वाइब्रेनियम,"}, {"text": "B", "cue": "वाइब्रेनिम"}]}
    out = beats.time_beats(scene)
    assert out[0]["at"] == 1.0 and out[1]["at"] >= out[0]["at"] + beats.MIN_GAP - 0.01 and out[1]["at"] <= 2.5


# ----------------------------------------------------------------------------- story: characters, places, shots
BIBLE = {
    "title": "Karna Ka Daan", "title_hi": "कर्ण का दान", "source": "Mahabharat", "parts_total": 1, "art_style": "epic",
    "characters": [
        {"id": "karna", "name": "Karna", "hindi": "कर्ण", "role": "the generous warrior-king", "personality": "proud, loyal, generous", "speech": "slow, dignified",
         "expressions": "calm eyes, a rare sad smile", "relations": "friend of Duryodhan",
         "appearance": {"face": "man in his thirties with bronze skin and sharp eyes", "build": "tall and broad", "hair": "long black hair, trimmed moustache", "attire": "saffron dhoti and golden armour",
                        "ornaments": "sun-shaped earrings", "signature": "a golden kavach", "colors": "gold and saffron"}},
        {"id": "indra", "name": "Indra", "hindi": "इंद्र", "look": "An old Brahmin beggar with a white beard, thin frame, ochre robe and a wooden staff, secretly glowing at the edges."},
    ],
    "locations": [{"id": "river", "name": "Ganga riverbank", "look": "a wide river at dawn with stone ghats, floating marigolds, folded mist and soft saffron light on the water"}],
    "parts": [{"part": 1, "summary": "s", "beats": ["a", "b", "c"], "ending": "e"}],
}


def story_scene(i, **extra):
    return {"voiceover": f"सुबह का समय था और कर्ण नदी किनारे खड़े थे{i}।", "delivery": {"tone": "reverent", "emphasis": ["कर्ण"]}, "characters": ["karna"], "camera": "zoom_in", "mood": "divine", "importance": 2,
            "shot": {"shot_type": "low angle", "location": "river", "time_of_day": "dawn", "light": "soft golden light", "action": "Karna stands waist-deep in the river, palms raised to the rising sun",
                     "expressions": {"karna": "eyes closed, serene"}, "props": "floating marigolds"}, **extra}


def test_bible_composes_a_fixed_look_from_the_appearance_and_keeps_the_profile():
    b = story_bible.normalize_bible(BIBLE, plan_entry={})
    karna = b["characters"][0]
    assert "golden armour" in karna["look"] and "always with a golden kavach" in karna["look"] and karna["personality"] == "proud, loyal, generous"
    assert b["characters"][1]["look"].startswith("An old Brahmin")  # the older `look` form still works
    assert b["locations"][0]["id"] == "river"


def test_story_scene_layers_stay_separate_and_the_picture_prompt_is_composed():
    bible = story_bible.normalize_bible(BIBLE, plan_entry={})
    data = {"description": "d", "tags": [], "thumb_scene": 1, "thumb_text": "t",
            "scenes": [story_scene(i, **({"voiceover": "[camera zoom] Narrator: सुबह का समय था। कर्ण नदी किनारे खड़े थे।"} if i == 0 else {})) for i in range(5)]}
    out = story_script.normalize_script(data, bible)
    s0 = out["scenes"][0]
    assert s0["narration"] == "सुबह का समय था। कर्ण नदी किनारे खड़े थे।"  # the direction and label are gone from the spoken words
    assert "Low-angle heroic shot" in s0["image_prompt"] and "Ganga riverbank" in s0["image_prompt"] and "dawn" in s0["image_prompt"] and "Karna: eyes closed, serene" in s0["image_prompt"]
    assert "golden armour" not in s0["image_prompt"]  # the fixed look is added by story_art, not written by the model
    assert s0["delivery"]["tone"] == "reverent" and s0["shot"]["shot_type"] == "low_angle" and s0["location"] == "river"
    prompt = story_art.scene_prompt(s0, bible)
    assert "golden armour" in prompt and "PLACE" in prompt and "stone ghats" in prompt


def test_story_writer_shape_round_trips():
    bible = story_bible.normalize_bible(BIBLE, plan_entry={})
    data = {"description": "d", "tags": [], "thumb_scene": 1, "thumb_text": "t", "scenes": [story_scene(i) for i in range(5)]}
    out = story_script.normalize_script(data, bible)
    again = story_script.normalize_script(json.loads(story_script._dump(out)), bible)
    assert [s["narration"] for s in again["scenes"]] == [s["narration"] for s in out["scenes"]]
    assert [s["image_prompt"] for s in again["scenes"]] == [s["image_prompt"] for s in out["scenes"]]
    assert again["scenes"][0]["delivery"]["tone"] == "reverent"


def test_unknown_location_and_character_in_a_shot_are_dropped():
    bible = story_bible.normalize_bible(BIBLE, plan_entry={})
    shot = story_script.clean_shot({"shot_type": "spin", "location": "moon", "action": "Karna waves", "expressions": {"karna": "calm", "ghost": "x"}}, bible)
    assert shot["shot_type"] == "medium" and shot["location"] == "" and shot["expressions"] == {"karna": "calm"}


def test_story_prompts_format_without_stray_braces():
    bible = story_bible.normalize_bible(BIBLE, plan_entry={})
    captured = {}
    orig = story_script.llm.generate_json
    story_script.llm.generate_json = lambda prompt, *a, **k: captured.setdefault("p", prompt) and {"scenes": []}
    try:
        try:
            story_script.write_part(bible=bible, part=1, seconds=50, recap=None, api_key="k", niche_config={})
        except ValueError:
            pass
    finally:
        story_script.llm.generate_json = orig
    p = captured["p"]
    assert "VOICEOVER RULES" in p and "SHOT RULES" in p and "reverent" in p and "low_angle" in p and "personality" in p
    assert "{tones}" not in p and "{shot_types}" not in p


# ----------------------------------------------------------------------------- the writer end to end (fake model)
NICHE = {"audience": "fans", "tone": "fun", "description": "d"}


def test_write_script_accepts_the_layered_answer_and_returns_the_flat_scene(monkeypatch):
    monkeypatch.setattr(script_writer.llm, "generate_json", lambda *a, **k: json.loads(script_writer.EXAMPLE_SCRIPT))
    out = script_writer.write_script(topic="t", angle="a", niche_config=NICHE, api_key="k", plan_entry={"format_hint": "one fact"})
    s = out["scenes"][2]
    assert s["narration"].startswith("तब फ़ोन") and s["cast"]["character"] == "shade" and s["action"] and s["delivery"]["tone"] == "hushed" and s["scene_brief"]["time"] == "dusk"


def test_the_prompt_carries_every_layer_rule_and_the_format_hint(monkeypatch):
    seen = {}
    monkeypatch.setattr(script_writer.llm, "generate_json", lambda prompt, *a, **k: seen.setdefault("p", prompt) and json.loads(script_writer.EXAMPLE_SCRIPT))
    script_writer.write_script(topic="t", angle="a", niche_config=NICHE, api_key="k", plan_entry={"format_hint": "UNIQUE-HINT"}, brief={"payoff": "THE-LOOP", "visual_motif": "A-MOTIF", "key_points": ["k"]})
    p = seen["p"]
    for needle in ("VOICEOVER = the words the voice speaks", "DELIVERY (per scene", "SCENE BUILDING", "CHARACTERS (stage layer", "UNIQUE-HINT", "THE-LOOP", "A-MOTIF", "HOOK (scene 1 voiceover"):
        assert needle in p


def test_review_keeps_the_draft_when_the_editor_makes_the_mechanical_checks_worse(monkeypatch):
    good = example()
    bad = json.loads(script_writer.EXAMPLE_SCRIPT)
    for sc in bad["scenes"]:
        sc["voiceover"] = "बैटरी 20 प्रतिशत " + sc["voiceover"] + " " + " ".join(["शब्द"] * 12)  # digits and over-long scenes
    monkeypatch.setattr(script_writer.llm, "generate_json", lambda *a, **k: bad)
    out, improved = script_writer.review_script(good, topic="t", niche_config=NICHE, api_key="k")
    assert not improved and out is good
