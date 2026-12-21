"""The whole story Short, from bible to finished video. Returns the same kind of package main._finish() uploads.

bible -> script (writer + director pass + quality gate) -> voice (silence-trimmed) -> fit to length -> captions -> pictures
-> render -> music -> thumbnail -> safety check
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import voiceprefs
from . import characters, script_writer, voiceover, content_safety_check, music, pacing, quality, stories, story_art, story_bible, story_script, thumbnail_generator, tts
from . import captions as captions_mod
from .scene_renderer import render_story

MUSIC_FOR = {"devotional": "devotional", "epic": "epic", "suspense": "suspense", "playful": "playful"}
MAX_VOICE_REWRITES = 2  # how often a too-long script is rewritten shorter after hearing the real voice
RATE_FILE = "voice_rate.json"


def _load_rate(data_dir: Path) -> float:
    """The speaking speed (Hindi words per second) learned from earlier runs, so the next script is written to the right length the first time."""
    try:
        return float(json.loads((data_dir / RATE_FILE).read_text(encoding="utf-8"))["wps"])
    except (OSError, ValueError, KeyError, TypeError):
        return story_bible.WORDS_PER_SECOND


def _learn_rate(data_dir: Path, measured: float) -> None:
    """Moves the saved speed 40% of the way to this run's measurement (one odd run cannot swing it)."""
    try:
        old = _load_rate(data_dir)
        new = max(1.5, min(3.0, 0.6 * old + 0.4 * measured))
        data_dir.mkdir(parents=True, exist_ok=True)
        (data_dir / RATE_FILE).write_text(json.dumps({"wps": round(new, 3)}), encoding="utf-8")
    except OSError:
        pass


def _shorten_words(script: dict[str, Any], *, bible: dict[str, Any], part: int, max_words: int, api_key: str, tries: int = 2) -> dict[str, Any]:
    """Before any voice is made: while the script has more words than fit, ask the editor for a shorter version that keeps the whole story."""
    for k in range(tries):
        words = story_script._words(script)
        if words <= max_words:
            break
        target = int(max_words * (0.96 - 0.06 * k))
        try:
            script = {**script, **story_script.shorten_part(script, bible=bible, part=part, target_words=target, api_key=api_key)}
            print(f"      Script shortened: {words} -> {story_script._words(script)} words (limit {max_words})")
        except Exception as e:  # noqa: BLE001
            print(f"      Shorten skipped ({type(e).__name__}: {str(e)[:100]})")
            break
    return script


def produce(*, settings: dict[str, Any], niche_config: dict[str, Any], plan_entry: dict[str, Any], idea: str | None, parts_hint: int | None, series: dict[str, Any] | None,
            store: dict[str, Any], recent_topics: list[str], day_key: str, run_id: str, work_dir: Path, data_dir: Path, api_key: str) -> dict[str, Any]:
    limit = pacing.story_limit(settings.get("story_max_seconds"))  # never above 59 s, whatever the settings say
    seconds = min(float(settings.get("story_target_seconds", 54)), limit - 3.0)
    wps = float(settings.get("story_words_per_second") or _load_rate(data_dir))
    story_bible.set_words_per_second(wps)
    scenes_n = story_script.scenes_for(seconds)
    print(f"      Length plan: aim {seconds:.0f}s, hard limit {limit:.0f}s, {scenes_n} scenes, at most {story_bible.word_budget(seconds, scenes_n)} words ({story_bible.WORDS_PER_SECOND:.2f} words/s)")

    # 1. the bible (a new story) or the saved one (Part 2). The channel's saved characters (data/characters.json) are offered to the bible writer, and a person who
    #    is already saved gets the saved face, clothes and personality back, so Krishna or Hanuman look the same in every story.
    lib = characters.load(characters.path_in(data_dir))
    if series:
        bible, part = series["bible"], int(series["next_part"])
        series_id = series["id"]
        print(f"[1/7] Story: Part {part}/{bible['parts_total']} of {bible['title']!r} (series {series_id})")
    else:
        bible = story_bible.make_bible(idea=idea, niche_config=niche_config, plan_entry=plan_entry, recent_topics=recent_topics, target_seconds=seconds, scenes=scenes_n, api_key=api_key, parts_hint=parts_hint,
                                       known_characters=characters.known_for_story(lib, plan_entry))
        restored = characters.apply_to_bible(bible, lib)
        if restored:
            print(f"      Saved characters brought back: {', '.join(restored)}")
        part, series_id = 1, stories.new_series_id(day_key, bible["title"])
        print(f"[1/7] Story: {bible['title']!r}, {bible['parts_total']} part(s), {len(bible['characters'])} characters, source: {bible['source']}")
    total_parts = int(bible["parts_total"])

    # 2. the script: write, director's pass, quality gate
    recap = stories.recap_for(series) if series else None
    script = story_script.write_part(bible=bible, part=part, seconds=seconds, recap=recap, api_key=api_key, niche_config=niche_config)
    script, improved = story_script.review_part(script, bible=bible, part=part, seconds=seconds, api_key=api_key)
    ctx = {"bible": bible, "part": part, "seconds": seconds}
    script, score, notes = quality.improve(script, api_key=api_key, minimum=float(settings.get("quality_min", 7.5)), story=ctx)
    print(f"      Quality: {score} {notes}")
    script = _shorten_words(script, bible=bible, part=part, max_words=int(story_bible.word_budget(seconds, len(script["scenes"])) * 1.08), api_key=api_key)  # the editor passes can grow it again
    part1_id = next((p.get("video_id") for p in (series or {}).get("parts_done", []) if p["part"] == 1), None)
    script["title"] = story_script.build_title(bible, part)
    script["description"] = story_script.build_description(bible, script, part, part1_video_id=part1_id)
    script["tags"] = story_script.build_tags(bible, script, part)
    script = script_writer.finalize_metadata(script)  # adds #Shorts and two topic hashtags, as for every other Short
    scenes = script["scenes"]
    print(f"[2/7] Script: {len(scenes)} scenes, {story_script._words(script)} words, title={script['title']!r}, director pass={'improved' if improved else 'kept draft'}")

    # 3. voice. The real voice decides the length: too long -> the editor shortens the script (story kept whole) and the voice is made again;
    #    only then a little speed-up or, at the very end, a few unimportant scenes are dropped. A video that still does not fit is never made.
    audio_dir = work_dir / "audio"
    tries = 0
    while True:
        engine = voiceprefs.narrate(settings, api_key=api_key, scenes=script["scenes"], voice=settings["voice"].get("hi", "hi-IN-MadhurNeural"), work_dir=audio_dir / f"try{tries}", rate=settings.get("voice_rate", "+0%"),
                             story=True, story_voice=settings.get("story_voice"), story_rate=settings.get("story_voice_rate", "+4%"),
                             speed=float(settings.get("story_voice_speed", 1.06)), pause_cap=float(settings.get("voice_pause_cap", 0.30)),
                             character_voices=bool(settings.get("character_voices", False)), target_wps=float(settings["story_target_wps"]) if settings.get("story_target_wps") else None)
        scenes = script["scenes"]
        raw_total = pacing.story_total(scenes)
        if tries == 0 and pacing.voice_seconds(scenes) > 5:
            _learn_rate(data_dir, pacing.word_count(scenes) / pacing.voice_seconds(scenes))
        if raw_total <= limit * 1.05 or tries >= MAX_VOICE_REWRITES:
            break
        target = pacing.words_for_limit(scenes, limit)
        if tries:
            target = int(target * 0.94)
        print(f"      Voice is {raw_total:.0f}s, over the {limit:.0f}s limit: shortening the script to about {target} words (try {tries + 1}/{MAX_VOICE_REWRITES})")
        try:
            new = story_script.shorten_part(script, bible=bible, part=part, target_words=target, api_key=api_key)
        except Exception as e:  # noqa: BLE001
            print(f"      Shorten failed ({type(e).__name__}: {str(e)[:100]})")
            break
        script["scenes"], script["thumb_scene"] = new["scenes"], new["thumb_scene"]
        tries += 1
    kept, factor, dropped = pacing.drop_to_fit(scenes, limit)
    if dropped:
        script["scenes"] = scenes = kept
    if factor > 1.001:
        for i, s in enumerate(scenes):
            tts.speed_scene(s, factor, audio_dir / f"try{tries}" / f"scene_{i:02d}.fast.wav")
    total = pacing.story_total(scenes)
    if total > limit + 0.5:
        raise pacing.LengthError(f"voice is {total:.0f}s after {tries} rewrite(s), limit {limit:.0f}s")
    for s in scenes:
        s["captions"] = captions_mod.chunk_words(s["words"], float(s["duration_seconds"]))
    print(f"[3/7] Voice ({engine}): {total:.1f}s" + (f", sped up {factor}x" if factor > 1.001 else "") + (f", dropped {dropped} scene(s)" if dropped else "") + (f", script shortened {tries}x" if tries else ""))

    try:  # the layers as separate files: voiceover.txt is ONLY the spoken words, shotlist = pictures, characters.json = the bible
        pack = voiceover.export(script, work_dir / "script_pack", bible)
    except Exception as e:  # noqa: BLE001
        print(f"      Script pack skipped ({type(e).__name__}: {str(e)[:120]})")
        pack = {}

    # 4. pictures
    sheets_dir = stories.assets_path(data_dir / "stories", series_id)
    counts = story_art.add_story_images(scenes, bible, work_dir / "images", sheets_dir, api_key, library_dir=data_dir / characters.SHEET_DIR, shared_ids=characters.shareable_ids(bible))
    print(f"      Pictures: {counts['ai']} AI, {counts['fallback']} painted fallback, {counts['sheets']} character sheets")

    try:  # the story's people join the channel library (new ones with their fixed look, known ones count one more appearance)
        topic_label = f"{bible['title']} (Part {part}/{total_parts})" if total_parts > 1 else bible["title"]
        counts_lib = characters.remember_bible(lib, bible, day_key, topic_label)
        characters.save(characters.path_in(data_dir), lib)
        characters.prune_sheets(data_dir, lib)
        print(f"      Character library: {counts_lib['new']} new, {counts_lib['seen']} seen again ({len(lib['characters'])} saved)")
    except Exception as e:  # noqa: BLE001
        print(f"      Character library not saved ({type(e).__name__}: {str(e)[:120]})")

    # 5. render + music
    meta = {"part": part, "parts_total": total_parts, "theme_label": bible.get("theme") or plan_entry.get("theme", ""), "title_hi": bible.get("title_hi") or bible["title"],
            "title_en": bible["title"], "moral": bible.get("moral", "")}
    final_mp4 = render_story(scenes=scenes, meta=meta, work_dir=work_dir / "render", out_mp4=work_dir / "final.mp4", fps=settings.get("fps", 30),
                             resolution=(settings["resolution"]["width"], settings["resolution"]["height"]))
    try:
        final_mp4 = music.add_music(final_mp4, work_dir / "final_music.mp4", work_dir, volume=float(settings.get("story_music_volume", 0.16)), seed=int(run_id[-6:]),
                                    style=MUSIC_FOR.get(plan_entry.get("music", "devotional"), "devotional"))
    except Exception as e:  # noqa: BLE001
        print(f"      Music skipped ({type(e).__name__}: {str(e)[:200]})")
    print(f"[4/7] Rendered: {final_mp4}")

    # 6. thumbnail + safety
    thumb_scene = scenes[min(script["thumb_scene"], len(scenes) - 1)]
    try:
        thumb = thumbnail_generator.generate_story_thumbnail(
            image_path=thumb_scene.get("image_path", ""), text=script["thumb_text"] or bible.get("title_hi") or bible["title"],
            part_label=f"PART {part}/{total_parts}" if total_parts > 1 else "", theme=meta["theme_label"], out_path=work_dir / "thumbnails" / "thumbnail_00.png")
    except Exception as e:  # noqa: BLE001
        print(f"      Thumbnail skipped ({type(e).__name__}: {str(e)[:200]})")
        thumb = None
    print(f"[5/7] Thumbnail: {thumb}")
    safety = content_safety_check.check_script_safety(title=script["title"], description=script["description"], scenes=scenes, api_key=api_key, kind="story")
    print(f"[6/7] Safety: safe={safety['safe']} concerns={safety['concerns']}")

    story_info = {"series_id": series_id, "theme_key": plan_entry.get("story_theme", ""), "theme": plan_entry.get("theme", ""), "part": part, "parts_total": total_parts,
                  "bible": None if series else bible, "summary": bible["parts"][part - 1]["summary"], "last_line": scenes[-1]["narration"]}
    return {"theme": plan_entry.get("theme", "Story"), "topic_data": {"topic": f"{bible['title']} (Part {part}/{total_parts})" if total_parts > 1 else bible["title"], "angle": bible["parts"][part - 1]["summary"][:200]},
            "script": script, "script_pack": pack, "final_mp4": final_mp4, "thumbnail_path": thumb, "safety": safety, "total": total, "score": score, "notes": notes, "story": story_info}


def record_after_upload(store: dict[str, Any], story: dict[str, Any], *, video_id: str | None, day_key: str, title: str, privacy: str) -> None:
    series = next((s for s in store["series"] if s["id"] == story["series_id"]), None)
    bible = story["bible"] or (series or {}).get("bible")
    stories.record_part(store, series=series, series_id=story["series_id"], theme_key=story["theme_key"], theme=story["theme"], bible=bible, part=story["part"],
                        video_id=video_id, day_key=day_key, title=title, summary=story["summary"], last_line=story["last_line"], privacy=privacy)

