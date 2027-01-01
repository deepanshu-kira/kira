"""Shorts made in advance (the queue), "make now" always being new, and the hard length limit. Offline."""
from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import llm, pacing, readyq, stories, story_script, story_themes, tts  # noqa: E402
from test_story import BIBLE_JSON, CATALOG, fake_tone, script_json  # noqa: E402


# ----------------------------------------------------------------------------- length helpers
def test_story_limit_can_never_exceed_the_hard_cap():
    assert pacing.story_limit(None) == pacing.MAX_SECONDS
    assert pacing.story_limit(240) == pacing.HARD_CAP_SECONDS
    assert pacing.story_limit("junk") == pacing.MAX_SECONDS
    assert pacing.story_limit(40) == 40


def _scenes(n, secs, importance=2):
    return [{"narration": "a b c d e f g h i j", "duration_seconds": secs, "importance": importance} for _ in range(n)]


def test_words_for_limit_uses_the_real_voice_speed():
    sc = _scenes(9, 5.0)  # 10 words per 5 s = 2 words/s
    words = pacing.words_for_limit(sc, 58)
    fixed = pacing.STORY_END_EXTRA + pacing.STORY_TAIL_PAD * 9
    assert abs(words - (58 - 1.0 - fixed) * 2.0) <= 1


def test_drop_to_fit_speeds_up_a_little_then_drops_unimportant_middle_scenes_and_reports_a_miss():
    kept, factor, dropped = pacing.drop_to_fit(_scenes(9, 6.2), 58)  # about 8% over: a speed-up is enough
    assert dropped == 0 and 1.0 < factor <= pacing.MAX_SPEEDUP and pacing.fitted_total(kept, factor) <= 58.01
    sc = _scenes(9, 7.2)
    for i, s in enumerate(sc):
        s["importance"] = 1 if i in (3, 4) else 3
    kept, factor, dropped = pacing.drop_to_fit(sc, 58)
    assert dropped >= 1 and kept[0] is sc[0] and kept[-1] is sc[-1] and pacing.fitted_total(kept, factor) <= 58.01
    kept, factor, dropped = pacing.drop_to_fit(_scenes(10, 22.0), 58)  # hopeless: the caller must see it does not fit
    assert pacing.fitted_total(kept, factor) > 58


def test_a_script_over_the_word_budget_is_not_accepted_as_first_draft(monkeypatch):
    bible = __import__("engine.story_bible", fromlist=["x"]).normalize_bible(BIBLE_JSON, plan_entry={}, force_parts=2)
    calls = []

    def gen(prompt, api_key=None, temperature=0.7, **kw):
        calls.append(prompt)
        d = script_json()
        if len(calls) < 3:  # the first two drafts are far too long
            for s in d["scenes"]:
                s["narration"] = (s["narration"] + " ") * 3
        return d

    monkeypatch.setattr(llm, "generate_json", gen)
    out = story_script.write_part(bible=bible, part=1, seconds=50, recap=None, api_key="k", niche_config={})
    assert len(calls) == 3 and story_script._words(out) < 140  # it asked again until a draft fit


# ----------------------------------------------------------------------------- the queue
def _pkg(day, *, series=None, part=1, total=2, idea=None, title="T"):
    return {"day_key": day, "theme": "Mahabharat Ki Kahani", "topic_data": {"topic": title, "angle": "a"}, "script": {"title": title, "scenes": []}, "script_pack": {}, "run_id": "r", "safety": {"safe": True},
            "source": "auto", "idea_id": idea, "total": 52.0, "score": 8.0, "notes": "", "trending": False,
            "story": {"series_id": series, "theme_key": "mahabharat", "theme": "Mahabharat", "part": part, "parts_total": total, "bible": {"title": "B", "parts_total": total}, "summary": "s", "last_line": "l"} if series else None}


def _store(root, day, **kw):
    mp4 = root.parent / f"{day}.mp4"
    mp4.parent.mkdir(parents=True, exist_ok=True)
    mp4.write_bytes(b"x" * 10)
    pkg = _pkg(day, **kw)
    pkg["final_mp4"], pkg["thumbnail_path"] = str(mp4), None
    return readyq.save(root, day, pkg, copy_pack=lambda pack, dest: {})


def test_queue_roundtrip_slots_and_order(tmp_path):
    root = tmp_path / "ready"
    assert readyq.items(root) == []
    assert readyq.next_slot([], today="2026-12-18", posted_today=False, ahead=2) == "2026-12-18"
    assert readyq.next_slot([], today="2026-12-18", posted_today=True, ahead=2) == "2026-12-19"
    _store(root, "2026-12-18")
    q = readyq.items(root)
    assert [p["day_key"] for p in q] == ["2026-12-18"] and Path(q[0]["final_mp4"]).is_file()
    assert readyq.next_slot(q, today="2026-12-18", posted_today=False, ahead=2) == "2026-12-19"
    _store(root, "2026-12-19")
    assert readyq.next_slot(readyq.items(root), today="2026-12-18", posted_today=False, ahead=2) is None  # full
    assert readyq.next_slot(readyq.items(root), today="2026-12-18", posted_today=False, ahead=3) == "2026-12-20"
    assert [x["title"] for x in readyq.summary(readyq.items(root))] == ["T", "T"]


def test_pick_prefers_today_and_never_posts_part2_before_part1(tmp_path):
    root = tmp_path / "ready"
    _store(root, "2026-12-18", series="s", part=1)
    _store(root, "2026-12-19", series="s", part=2)
    q = readyq.items(root)
    assert readyq.pick(q, "2026-12-19")["story"]["part"] == 1  # a manual Short took the 18th, so Part 1 goes on the 19th, not Part 2
    assert readyq.pick(q, "2026-12-18")["story"]["part"] == 1
    readyq.remove(q[0])
    assert readyq.pick(readyq.items(root), "2026-12-20")["story"]["part"] == 2


def test_old_single_ready_folder_is_migrated(tmp_path):
    root = tmp_path / "ready"
    root.mkdir()
    (root / "final.mp4").write_bytes(b"x")
    (root / "meta.json").write_text(json.dumps({"day_key": "2026-12-18", "final_mp4": "/old/final.mp4", "script_pack": {}}), encoding="utf-8")
    q = readyq.items(root)
    assert len(q) == 1 and q[0]["day_key"] == "2026-12-18" and (root / "2026-12-18" / "final.mp4").is_file() and not (root / "meta.json").exists()


def test_part2_can_be_made_in_advance_and_upload_keeps_the_chain_intact():
    bible = {"title": "B", "parts_total": 2}
    store = {"series": []}
    stories.record_part(store, series=None, series_id="s", theme_key="m", theme="M", bible=bible, part=1, video_id=None, day_key="2026-12-18", title="t", summary="s", last_line="l", privacy="queued")
    assert stories.due_part(store, "2026-12-19") is None  # a normal "make now" run must not make Part 2 while Part 1 is still waiting
    series = stories.due_part(store, "2026-12-19", include_queued=True)  # preparing tomorrow's Short can
    assert series and series["next_part"] == 2
    stories.record_part(store, series=series, series_id="s", theme_key="m", theme="M", bible=bible, part=2, video_id=None, day_key="2026-12-19", title="t2", summary="s2", last_line="l2", privacy="queued")
    assert series["status"] == "done"
    stories.record_part(store, series=series, series_id="s", theme_key="m", theme="M", bible=bible, part=1, video_id="vid1", day_key="2026-12-18", title="t", summary="s", last_line="l", privacy="private")
    assert series["status"] == "done" and series["next_part"] is None  # uploading Part 1 must not re-open the story
    assert [p["video_id"] for p in sorted(series["parts_done"], key=lambda p: p["part"])] == ["vid1", None]


def test_a_lost_queue_does_not_block_the_story():
    bible = {"title": "B", "parts_total": 2}
    store = {"series": []}
    stories.record_part(store, series=None, series_id="s", theme_key="m", theme="M", bible=bible, part=1, video_id=None, day_key="2026-12-18", title="t", summary="s", last_line="l", privacy="queued")
    assert stories.forget_orphan_queued(store, {("s", 1)}) is False  # still waiting: kept
    assert stories.forget_orphan_queued(store, set()) is True and store["series"] == []  # lost: forgotten
    stories.record_part(store, series=None, series_id="t", theme_key="m", theme="M", bible=bible, part=1, video_id="v1", day_key="2026-12-17", title="t", summary="s", last_line="l", privacy="private")
    s2 = store["series"][0]
    stories.record_part(store, series=s2, series_id="t", theme_key="m", theme="M", bible=bible, part=2, video_id=None, day_key="2026-12-18", title="t2", summary="s", last_line="l", privacy="queued")
    assert s2["status"] == "done"
    stories.forget_orphan_queued(store, set())
    assert s2["status"] == "open" and s2["next_part"] == 2  # Part 2 can be made again


# ----------------------------------------------------------------------------- main.run
@pytest.fixture
def env(tmp_path, monkeypatch):
    import main

    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(main, "STATE_PATH", tmp_path / "state.json")
    monkeypatch.setattr(main, "DATA_DIR", tmp_path)
    monkeypatch.setattr(main, "STORIES_PATH", tmp_path / "stories.json")
    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path / "out")
    monkeypatch.setattr(main.kira_sync, "next_idea", lambda skip=None: None)
    pushed = []
    monkeypatch.setattr(main.kira_sync, "push_queue", lambda items: pushed.append(items) or True)
    monkeypatch.setattr(main.planner, "todays_plan", lambda plan, **kw: story_themes.build_plan_entry("mahabharat", CATALOG, day=kw.get("override_day") or "mon"))
    return main, pushed


def _fake_produce(log):
    def produce(**kw):
        series = kw["series"]
        part = int(series["next_part"]) if series else 1
        log.append((kw["day_key"], part))
        mp4 = Path(kw["work_dir"]).parent / f"video_{len(log)}.mp4"
        mp4.parent.mkdir(parents=True, exist_ok=True)
        mp4.write_bytes(b"v")
        return {"theme": "Mahabharat Ki Kahani", "topic_data": {"topic": f"B (Part {part}/2)", "angle": "a"}, "script": {"title": f"B (Part {part}/2)", "scenes": []}, "script_pack": {}, "final_mp4": str(mp4),
                "thumbnail_path": None, "safety": {"safe": True}, "total": 52.0, "score": 8.0, "notes": "",
                "story": {"series_id": "s1", "theme_key": "mahabharat", "theme": "Mahabharat", "part": part, "parts_total": 2, "bible": None if series else {"title": "B", "parts_total": 2}, "summary": "s", "last_line": "l"}}
    return produce


def test_prepare_fills_the_queue_ahead_with_part1_then_part2_and_stops_when_full(env, monkeypatch):
    main, pushed = env
    base = main.load_settings()
    monkeypatch.setattr(main, "load_settings", lambda: {**base, "shorts_per_day": 1, "queue_ahead": 2})
    made = []
    monkeypatch.setattr(main.story_pipeline, "produce", _fake_produce(made))
    monkeypatch.setattr(main, "_finish", lambda *a, **k: (_ for _ in ()).throw(AssertionError("prepare must not upload")))
    today = main.planner.ist_day_key()
    tomorrow = (date.fromisoformat(today) + timedelta(days=1)).isoformat()
    assert main.run(dry_run=False, manual_topic=None, prepare=True) is None
    assert main.run(dry_run=False, manual_topic=None, prepare=True) is None
    assert made == [(today, 1), (tomorrow, 2)]  # tomorrow's Short is Part 2 of the story started for today
    assert main.run(dry_run=False, manual_topic=None, prepare=True) is None and len(made) == 2  # queue full: nothing new
    q = readyq.items(main.ready_root())
    assert [(p["day_key"], p["story"]["part"]) for p in q] == [(today, 1), (tomorrow, 2)]
    assert [len(x) for x in pushed][-1] == 2  # the dashboard was told
    assert json.loads((main.STORIES_PATH).read_text(encoding="utf-8"))["series"][0]["status"] == "done"


def test_scheduled_upload_posts_the_queued_short_but_make_now_always_makes_a_new_one(env, monkeypatch):
    main, _ = env
    made = []
    monkeypatch.setattr(main.story_pipeline, "produce", _fake_produce(made))
    main.run(dry_run=False, manual_topic=None, prepare=True)
    today = main.planner.ist_day_key()
    uploaded = []
    monkeypatch.setattr(main, "_finish", lambda pkg, settings, state, dry: uploaded.append(pkg["day_key"]) or {"ok": True})

    # "make now" (fresh) must NOT use the queued Short: it goes on to generate and the queue stays as it was
    real_catalog = main.story_themes.load_catalog
    monkeypatch.setattr(main.story_themes, "load_catalog", lambda: (_ for _ in ()).throw(RuntimeError("made a new one")))
    with pytest.raises(RuntimeError, match="made a new one"):
        main.run(dry_run=False, manual_topic=None, force=True, fresh=True)
    assert uploaded == [] and len(readyq.items(main.ready_root())) == 1

    # the scheduled upload (nothing special asked) posts it as today's Short and empties the queue
    monkeypatch.setattr(main.story_themes, "load_catalog", real_catalog)
    assert main.run(dry_run=False, manual_topic=None) == {"ok": True}
    assert uploaded == [today] and readyq.items(main.ready_root()) == []


def test_queued_ideas_are_not_used_twice(env, monkeypatch):
    main, _ = env
    seen = []
    monkeypatch.setattr(main.kira_sync, "next_idea", lambda skip=None: seen.append(list(skip or [])) or None)
    monkeypatch.setattr(main.story_pipeline, "produce", _fake_produce([]))
    root = main.ready_root()
    pkg_dir = _store(root, main.planner.ist_day_key(), series="s0", part=1, idea=7)
    assert pkg_dir.is_dir()
    main.run(dry_run=False, manual_topic=None, prepare=True)
    assert seen and all(s == [7] for s in seen)


# ----------------------------------------------------------------------------- a voice that is too long is fixed, or nothing is made
def _slow_voice(monkeypatch, per_word):
    def tone(text, path, key, *, style="", voice=None, **_options):
        speech = per_word * len(text.split())
        return fake_tone(" ".join(["w"] * max(1, round(speech / 0.34))), path, key)
    monkeypatch.setattr(tts, "_gemini", tone)


def _settings():
    return {"fps": 6, "resolution": {"width": 1080, "height": 1920}, "voice": {"hi": "hi-IN-MadhurNeural"}, "story_target_seconds": 54, "story_max_seconds": 240, "story_words_per_second": 3.0}


def _fake_llm(monkeypatch, shorten):
    def gen(prompt, api_key=None, temperature=0.7, **kw):
        if "TOO LONG" in prompt:
            return shorten()
        if "head writer" in prompt:
            return BIBLE_JSON
        if "Score this script" in prompt:
            return {"hook": 9, "story_flow": 9, "emotion": 8, "fidelity": 9, "sync": 9, "fixes": []}
        if "strict editor" in prompt or "director and a strict" in prompt or "master Hindi storyteller" in prompt:
            return script_json()
        raise AssertionError("unexpected prompt: " + prompt[:80])
    monkeypatch.setattr(llm, "generate_json", gen)


def test_too_long_voice_is_rewritten_shorter_and_the_limit_is_capped_at_59_seconds(tmp_path, monkeypatch):
    from engine import content_safety_check, story_pipeline

    def shorter():
        d = script_json()
        for s in d["scenes"]:
            s["narration"] = " ".join(s["narration"].split()[:6])
        return d

    _fake_llm(monkeypatch, shorter)
    _slow_voice(monkeypatch, 0.6)  # the first script is about 80 s of voice
    monkeypatch.setattr(content_safety_check, "check_script_safety", lambda **kw: {"safe": True, "concerns": [], "reasoning": "ok"})
    monkeypatch.setenv("STORY_IMAGES", "off")
    entry = story_themes.build_plan_entry("vikram_betaal", CATALOG)
    pkg = story_pipeline.produce(settings=_settings(), niche_config={"audience": "a", "tone": "t", "rules": "r"}, plan_entry=entry, idea=None, parts_hint=None, series=None, store={"series": []}, recent_topics=[],
                                 day_key="2026-12-18", run_id="20261218_000001", work_dir=tmp_path / "run", data_dir=tmp_path / "data", api_key="k")
    assert pkg["total"] <= pacing.HARD_CAP_SECONDS + 0.5, pkg["total"]  # story_max_seconds 240 in the settings is ignored above 59
    assert sum(len(s["narration"].split()) for s in pkg["script"]["scenes"]) <= 60
    assert json.loads((tmp_path / "data" / "voice_rate.json").read_text(encoding="utf-8"))["wps"] > 0  # the speaking speed was learned for next time
    saved = json.loads((tmp_path / "data" / "characters.json").read_text(encoding="utf-8"))["characters"]  # the story's people joined the channel library
    assert {"vikram", "betaal"} <= {c["id"] for c in saved} and all(c["kind"] == "story" and c["look"] and c["appearances"] == 1 for c in saved)


def test_a_video_that_cannot_be_made_to_fit_is_never_produced(tmp_path, monkeypatch):
    from engine import content_safety_check, story_pipeline

    _fake_llm(monkeypatch, lambda: script_json())  # the "shorter" rewrite is not shorter: refused
    _slow_voice(monkeypatch, 3.0)
    monkeypatch.setattr(content_safety_check, "check_script_safety", lambda **kw: {"safe": True, "concerns": [], "reasoning": "ok"})
    monkeypatch.setenv("STORY_IMAGES", "off")
    entry = story_themes.build_plan_entry("vikram_betaal", CATALOG)
    with pytest.raises(pacing.LengthError):
        story_pipeline.produce(settings=_settings(), niche_config={"audience": "a", "tone": "t", "rules": "r"}, plan_entry=entry, idea=None, parts_hint=None, series=None, store={"series": []}, recent_topics=[],
                               day_key="2026-12-18", run_id="20261218_000002", work_dir=tmp_path / "run", data_dir=tmp_path / "data", api_key="k")
    assert not (tmp_path / "run" / "final.mp4").exists()
