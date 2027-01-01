"""Story mode: themes, series memory, script validation, captions, pacing, and one full offline run (fake LLM + fake voice, real render)."""
from __future__ import annotations

import json
import math
import struct
import subprocess
import sys
import wave
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import captions, llm, pacing, stories, story_art, story_bible, story_script, story_themes, tts  # noqa: E402
from engine.planner import IST  # noqa: E402

CATALOG = story_themes.load_catalog()

BIBLE_JSON = {
    "title": "Betaal Ki Pehli Paheli", "title_hi": "बेताल की पहली पहेली", "source": "Baital Pachisi", "variation_note": "", "moral": "सच्चा न्याय भावना नहीं, विवेक से होता है।",
    "parts_total": 2, "why_parts": "riddle then answer", "art_style": "eerie night folk-tale illustration",
    "characters": [
        {"id": "vikram", "name": "Vikram", "hindi": "विक्रम", "look": "Tall, broad-shouldered king in his thirties with a trimmed black beard, bronze skin, golden crown with a red gem, maroon royal robes and a sword at his hip."},
        {"id": "betaal", "name": "Betaal", "hindi": "बेताल", "look": "Gaunt spirit with ash-grey skin, glowing white eyes, long matted black hair, tattered dark cloth, always hanging upside down, wisps of smoke around him."},
    ],
    "parts": [
        {"part": 1, "summary": "Vikram carries Betaal who tells a story of three princes and one princess and asks who deserves her.", "beats": ["Vikram reaches the peepal tree", "He ties Betaal and walks", "Betaal starts the story", "Three princes love one princess", "The princess dies", "Each prince does something different", "Betaal asks the question"], "ending": "Betaal asks who deserves her; Vikram must answer"},
        {"part": 2, "summary": "Vikram answers wisely and Betaal flies back to the tree.", "beats": ["Vikram thinks", "He gives reasoned answer", "Betaal laughs and escapes"], "ending": "Betaal flies back; Vikram turns again"},
    ],
}
LINES = [
    "आधी रात थी। श्मशान में राजा विक्रम पेड़ से लटके बेताल को उतार रहे थे।",
    "बेताल हँसा और बोला, राजन, रास्ता लंबा है, मैं तुम्हें एक कहानी सुनाता हूँ।",
    "एक नगर में तीन राजकुमार थे, और तीनों एक ही राजकुमारी से प्रेम करते थे।",
    "अचानक राजकुमारी बीमार पड़ी और उसने दम तोड़ दिया। नगर में सन्नाटा छा गया।",
    "पहला राजकुमार उसकी राख के पास बैठकर बारह साल रोता रहा।",
    "दूसरे ने उसकी हड्डियाँ गंगा में बहाईं और संन्यासी बन गया।",
    "तीसरा एक साधु के पास गया और उसे फिर से जीवित करने की विद्या सीखी।",
    "विद्या से राजकुमारी जी उठी। अब बेताल ने पूछा, राजन, बताओ, वह किसकी होगी?",
    "अगर तुमने जानकर भी जवाब नहीं दिया, तो तुम्हारा सिर टुकड़े-टुकड़े हो जाएगा। क्या जवाब देंगे विक्रम? कल भाग दो देखिए।",
]


def script_json():
    cams = ["zoom_in", "pan_left", "zoom_out", "pan_right", "tilt_up"]
    moods = ["mystery", "suspense", "calm", "sorrow", "sorrow", "sorrow", "divine", "joy", "suspense"]
    return {"description": "बेताल की पहेली और राजा विक्रम की परीक्षा। कौन है राजकुमारी का असली हक़दार?", "tags": ["Vikram Betaal", "Hindi Kahani", "Baital Pachisi"], "thumb_scene": 2, "thumb_text": "Kiski Hogi Woh?",
            "scenes": [{"narration": t, "image_prompt": f"Cinematic night scene number {i}, Vikram and Betaal at the ancient peepal tree in a cremation ground, moonlight and mist, wide shot", "characters": ["vikram", "betaal"][: 1 + (i % 2)],
                        "camera": cams[i % 5], "mood": moods[i], "importance": 1 if i in (4, 5) else 2} for i, t in enumerate(LINES)]}


def fake_tone(text: str, path: Path, key: str, *, style: str = "", voice: str | None = None, **_options) -> float:
    """A fake Gemini voice: 0.4 s of silence, a tone as long as the words need, 0.5 s of silence."""
    speech = 0.34 * len(text.split())
    rate = 24000
    frames = bytearray()
    for i in range(int(rate * (0.4 + speech + 0.5))):
        t = i / rate
        v = 0 if (t < 0.4 or t > 0.4 + speech) else int(9000 * math.sin(2 * math.pi * 220 * t) * (0.6 + 0.4 * math.sin(2 * math.pi * 3 * t)))
        frames += struct.pack("<h", v)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate)
        w.writeframes(bytes(frames))
    return 0.4 + speech + 0.5


# ----------------------------------------------------------------------------- themes
def test_catalog_has_all_requested_indian_themes():
    for key in ("mahabharat", "ramayan", "vikram_betaal", "krishna_leela", "shiv_katha", "panchatantra", "tenali_rama", "akbar_birbal", "dashavatar"):
        assert key in CATALOG
    assert all(t["pools"] and t["art_style"] and t["tradition"] for t in CATALOG.values())


def test_story_plans_only_use_known_themes():
    for name in ("story_plan.json", "mixed_plan.json"):
        plan = json.loads((Path(__file__).resolve().parent.parent / "config" / name).read_text(encoding="utf-8"))
        assert set(plan) == {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
        for entry in plan.values():
            for k in ([entry["story_theme"]] if "story_theme" in entry else entry.get("story_themes", [])):
                assert k in CATALOG, k


def test_rotating_theme_changes_by_week():
    entry = {"story_themes": ["panchatantra", "tenali_rama", "akbar_birbal"], "day": "sat"}
    picks = {story_themes.resolve_entry(entry, CATALOG, now=datetime(2026, 1, 5 + 7 * w, tzinfo=IST))["story_theme"] for w in range(3)}
    assert picks == {"panchatantra", "tenali_rama", "akbar_birbal"}


def test_non_story_entry_is_untouched():
    e = {"theme": "Marvel Monday", "pools": ["x"]}
    assert story_themes.resolve_entry(e, CATALOG) is e


@pytest.mark.parametrize("idea,theme", [("Karna ka kavach daan, Mahabharat story", "mahabharat"), ("vikram betaal ki kahani part 1 aur part 2", "vikram_betaal"), ("कहानी: हनुमान जी और संजीवनी", "hanuman_katha")])
def test_detect_story_ideas(idea, theme):
    assert story_themes.detect(idea, CATALOG) == theme


def test_superhero_ideas_are_not_stories():
    assert story_themes.detect("Why Spider-Man No Way Home broke the box office", CATALOG) is None
    assert story_themes.detect("Batman vs Superman who wins", CATALOG) is None


def test_parts_hint():
    assert story_themes.parts_hint("Karna story in part 1 and part 2") == 2
    assert story_themes.parts_hint("Panchatantra, ek hi part mein") == 1
    assert story_themes.parts_hint("Karna story") is None


# ----------------------------------------------------------------------------- bible and script validation
def test_bible_normalizes_and_enforces_two_parts():
    b = story_bible.normalize_bible(BIBLE_JSON, plan_entry={"tradition": "x"}, force_parts=2)
    assert b["parts_total"] == 2 and len(b["parts"]) == 2 and b["characters"][0]["id"] == "vikram"


def test_bible_rejects_missing_character_looks_and_beats():
    bad = json.loads(json.dumps(BIBLE_JSON))
    bad["characters"][0]["look"] = "king"
    bad["characters"][1]["look"] = "ghost"
    with pytest.raises(ValueError):
        story_bible.normalize_bible(bad, plan_entry={})
    bad = json.loads(json.dumps(BIBLE_JSON))
    bad["parts"][0]["beats"] = ["only one"]
    with pytest.raises(ValueError):
        story_bible.normalize_bible(bad, plan_entry={})


def test_single_part_forced_by_theme():
    b = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=1)
    assert b["parts_total"] == 1 and len(b["parts"]) == 1


def test_script_validation_accepts_good_and_rejects_latin_narration():
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    s = story_script.normalize_script(script_json(), bible)
    assert len(s["scenes"]) == 9 and s["scenes"][0]["importance"] == 3 and s["thumb_scene"] == 1
    bad = script_json()
    for sc in bad["scenes"]:
        sc["narration"] = "This is English narration and not Hindi at all"
    with pytest.raises(ValueError):
        story_script.normalize_script(bad, bible)


def test_script_unknown_character_camera_mood_are_repaired():
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    d = script_json()
    d["scenes"][0].update(characters=["BETAAL", "ghost"], camera="spin", mood="weird")
    s = story_script.normalize_script(d, bible)
    assert s["scenes"][0]["characters"] == ["betaal"] and s["scenes"][0]["camera"] in story_script.CAMERAS and s["scenes"][0]["mood"] == "calm"


def test_titles_and_descriptions_carry_part_info():
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    s = story_script.normalize_script(script_json(), bible)
    assert story_script.build_title(bible, 1).endswith("(Part 1/2)")
    assert "भाग 2 कल" in story_script.build_description(bible, s, 1)
    d2 = story_script.build_description(bible, s, 2, part1_video_id="abc123")
    assert "youtu.be/abc123" in d2 and "सीख" in d2


# ----------------------------------------------------------------------------- series memory
def test_series_part1_then_due_part2_then_done(tmp_path):
    store = {"series": []}
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    assert stories.due_part(store, "2026-12-17") is None
    s = stories.record_part(store, series=None, series_id="x1", theme_key="vikram_betaal", theme="Vikram Aur Betaal", bible=bible, part=1, video_id="v1", day_key="2026-12-17", title="t", summary="sum", last_line="last", privacy="public")
    assert s["next_part"] == 2 and s["due_day"] == "2026-12-18"
    assert stories.due_part(store, "2026-12-17") is None
    assert stories.due_part(store, "2026-12-18")["id"] == "x1"
    assert stories.recap_for(s)[0]["last_line"] == "last"
    stories.record_part(store, series=s, series_id="x1", theme_key="", theme="", bible=bible, part=2, video_id="v2", day_key="2026-12-18", title="t2", summary="s2", last_line="l2", privacy="public")
    assert s["status"] == "done" and stories.due_part(store, "2026-12-30") is None
    path = tmp_path / "stories.json"
    stories.save(path, store)
    assert stories.load(path)["series"][0]["parts_done"][1]["video_id"] == "v2"


def test_stale_series_is_abandoned(tmp_path):
    store = {"series": [{"id": "old", "status": "open", "started_day": "2026-12-01", "next_part": 2, "due_day": "2026-12-02"}]}
    stories.expire_stale(store, "2026-12-20", tmp_path)
    assert store["series"][0]["status"] == "abandoned"


# ----------------------------------------------------------------------------- captions, pacing, timing
def test_captions_chunk_without_overlap_and_no_lonely_word():
    words = tts._words("आधी रात थी। श्मशान में राजा विक्रम पेड़ से लटके बेताल को उतार रहे थे।", 6.0, 0.1, 5.8)
    chunks = captions.chunk_words(words, 6.0)
    assert 2 <= len(chunks) <= 6 and all(len(c["words"]) >= 2 for c in chunks)
    assert all(a["end"] <= b["start"] + 1e-6 for a, b in zip(chunks, chunks[1:]))
    assert [w["text"] for c in chunks for w in c["words"]] == "आधी रात थी। श्मशान में राजा विक्रम पेड़ से लटके बेताल को उतार रहे थे।".split()


def test_word_timing_pauses_at_punctuation():
    w = tts._words("राजन, रास्ता लंबा है।", 4.0, 0.0, 4.0)
    assert w[0]["end"] - w[0]["start"] > w[1]["end"] - w[1]["start"] * 0.9  # the comma word gets pause time
    assert abs(w[-1]["end"] - 4.0) < 0.01


def test_story_fit_prefers_speedup_then_drops_cheap_scenes():
    ok = [{"duration_seconds": 5.0} for _ in range(9)]
    assert pacing.plan_story_fit(ok)[1:] == (1.0, 0)
    long = [{"duration_seconds": 7.4, "importance": 2} for _ in range(9)]
    long[3]["importance"] = long[5]["importance"] = 1
    kept, factor, dropped = pacing.plan_story_fit(long)
    assert dropped >= 1 and factor <= pacing.MAX_SPEEDUP and kept[0] is long[0] and kept[-1] is long[-1]


def test_silence_trimming_and_timings(tmp_path):
    raw = tmp_path / "a.wav"
    fake_tone("एक दो तीन चार पाँच छह", raw, "k")
    cut, dur = tts.tighten(raw, tmp_path / "b.wav")
    assert cut == pytest.approx(0.3, abs=0.08) and 2.0 < dur < 2.9


# ----------------------------------------------------------------------------- fallback art
def test_fallback_art_is_valid_svg_per_mood():
    import xml.dom.minidom

    for mood in story_art.SKIES:
        xml.dom.minidom.parseString(story_art.fallback_art_svg({"mood": mood, "narration": "x", "characters": ["a"]}, 1))


def test_scene_prompt_contains_fixed_look_of_present_characters_only():
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    p = story_art.scene_prompt({"image_prompt": "At the tree", "characters": ["betaal"], "mood": "mystery"}, bible)
    assert "ash-grey skin" in p and "golden crown" not in p and "No text" in p


# ----------------------------------------------------------------------------- full offline run
def test_full_story_run_part1_then_part2(tmp_path, monkeypatch):
    from engine import content_safety_check, music, story_pipeline, thumbnail_generator

    calls = {"critic": 0}

    def fake_generate_json(prompt, api_key=None, temperature=0.7, **kw):
        if "head writer" in prompt:
            return BIBLE_JSON
        if "Score this script" in prompt:
            calls["critic"] += 1
            return {"hook": 9, "story_flow": 9, "emotion": 8, "fidelity": 9, "sync": 9, "fixes": []}
        if "strict editor" in prompt or "director and a strict" in prompt:
            return script_json()
        if "master Hindi storyteller" in prompt:
            d = script_json()
            if "Part 2 of 2" in prompt:
                d["scenes"][0]["narration"] = "पिछली बार बेताल ने सवाल पूछा था, और अब विक्रम ने मुँह खोला।"
            return d
        raise AssertionError("unexpected prompt: " + prompt[:80])

    monkeypatch.setattr(llm, "generate_json", fake_generate_json)
    monkeypatch.setattr(tts, "_gemini", fake_tone)
    monkeypatch.setattr(content_safety_check, "check_script_safety", lambda **kw: {"safe": True, "concerns": [], "reasoning": "ok"})
    monkeypatch.setenv("STORY_IMAGES", "off")
    settings = {"fps": 6, "resolution": {"width": 1080, "height": 1920}, "voice": {"hi": "hi-IN-MadhurNeural"}, "story_target_seconds": 50, "story_max_seconds": 58}
    niche = {"audience": "a", "tone": "t", "rules": "r"}
    entry = story_themes.build_plan_entry("vikram_betaal", CATALOG)
    store = {"series": []}
    pkg = story_pipeline.produce(settings=settings, niche_config=niche, plan_entry=entry, idea=None, parts_hint=None, series=None, store=store, recent_topics=[], day_key="2026-12-17", run_id="20261217_000001",
                                 work_dir=tmp_path / "run1", data_dir=tmp_path / "data", api_key="k")
    out = Path(pkg["final_mp4"])
    assert out.is_file() and pkg["story"]["part"] == 1 and pkg["story"]["parts_total"] == 2 and pkg["script"]["title"].endswith("(Part 1/2)")
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)], capture_output=True, text=True).stdout)
    assert 20 < dur < 61 and abs(dur - pkg["total"]) < 1.5, (dur, pkg["total"])
    streams = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(out)], capture_output=True, text=True).stdout
    assert "video" in streams and "audio" in streams
    assert pkg["thumbnail_path"] and Path(pkg["thumbnail_path"]).is_file()
    pack = pkg["script_pack"]  # the layers as separate files: the voiceover file holds the spoken words and nothing else
    assert Path(pack["voiceover.txt"]).read_text(encoding="utf-8").split() == " ".join(sc["narration"] for sc in pkg["script"]["scenes"]).split()
    assert "Cinematic night scene" not in Path(pack["voiceover.txt"]).read_text(encoding="utf-8") and "Cinematic night scene" in Path(pack["shotlist.md"]).read_text(encoding="utf-8")
    assert json.loads(Path(pack["characters.json"]).read_text(encoding="utf-8"))["characters"][0]["id"] == "vikram"

    story_pipeline.record_after_upload(store, pkg["story"], video_id="vid1", day_key="2026-12-17", title=pkg["script"]["title"], privacy="public")
    series = stories.due_part(store, "2026-12-18")
    assert series and series["next_part"] == 2
    pkg2 = story_pipeline.produce(settings=settings, niche_config=niche, plan_entry=entry, idea=None, parts_hint=None, series=series, store=store, recent_topics=[], day_key="2026-12-18", run_id="20261218_000001",
                                  work_dir=tmp_path / "run2", data_dir=tmp_path / "data", api_key="k")
    assert pkg2["story"]["part"] == 2 and "youtu.be/vid1" in pkg2["script"]["description"] and "सीख" in pkg2["script"]["description"]
    story_pipeline.record_after_upload(store, pkg2["story"], video_id="vid2", day_key="2026-12-18", title=pkg2["script"]["title"], privacy="public")
    assert store["series"][0]["status"] == "done"


# ----------------------------------------------------------------------------- routing (main.run)
def test_queued_story_idea_is_routed_and_marked_used(monkeypatch, tmp_path):
    import main

    seen = {}
    monkeypatch.setattr(main, "STATE_PATH", tmp_path / "state.json")
    monkeypatch.setattr(main, "STORIES_PATH", tmp_path / "stories.json")
    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(main.kira_sync, "next_idea", lambda skip=None: {"id": 7, "text": "Karna ka kavach daan, Mahabharat story"})
    monkeypatch.setattr(main, "_run_story", lambda **kw: seen.update(kw))
    main.run(dry_run=True, manual_topic=None)
    assert seen["idea_id"] == 7 and seen["story_entry"]["story_theme"] == "mahabharat"


def test_due_part2_wins_and_does_not_consume_queue(monkeypatch, tmp_path):
    import main

    seen = {}
    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    store = {"series": []}
    stories.record_part(store, series=None, series_id="s", theme_key="vikram_betaal", theme="Vikram Aur Betaal", bible=bible, part=1, video_id="v", day_key=main.planner.ist_day_key(), title="t", summary="s", last_line="l", privacy="public")
    store["series"][0]["due_day"] = "2000-01-01"
    stories.save(tmp_path / "stories.json", store)
    monkeypatch.setattr(main, "STATE_PATH", tmp_path / "state.json")
    monkeypatch.setattr(main, "STORIES_PATH", tmp_path / "stories.json")
    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(main.kira_sync, "next_idea", lambda skip=None: (_ for _ in ()).throw(AssertionError("queue must stay untouched")))
    monkeypatch.setattr(main, "_run_story", lambda **kw: seen.update(kw))
    main.run(dry_run=True, manual_topic=None)
    assert seen["series"]["id"] == "s" and seen["idea"] is None


def test_metadata_is_search_and_shorts_ready():
    from engine import script_writer

    bible = story_bible.normalize_bible(BIBLE_JSON, plan_entry={"theme": "Vikram Aur Betaal"}, force_parts=2)
    s = story_script.normalize_script(script_json(), bible)
    s["tags"] = story_script.build_tags(bible, s, 1)
    s["description"] = story_script.build_description(bible, s, 1)
    s = script_writer.finalize_metadata(s)
    assert "#Shorts" in s["description"] and "#VikramBetaal" in s["description"]
    assert s["description"].startswith("बेताल की पहली पहेली | Betaal Ki Pehli Paheli")
    assert sum(len(t) + 1 for t in s["tags"]) <= 450 and len(story_script.build_title(bible, 1)) <= 100
    assert "<" not in story_script.build_title({**bible, "title": "A <b> title"}, 1)
