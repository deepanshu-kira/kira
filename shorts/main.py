"""Orchestrator: plan -> topic -> script -> voice -> render -> thumbnail -> safety check -> upload -> report.

    python main.py                  # today's themed Short (IST weekday), publishes
    python main.py --dry-run        # everything except the real YouTube upload
    python main.py --idea "..."     # make a Short from your own idea (one line or a paragraph)
    python main.py --topic "..."    # same as --idea (older flag)
    python main.py --day thu        # use Thursday's theme today (testing)
    python main.py --force          # post even if today's Short already exists
    python main.py --trending       # EXTRA Short on a live trending topic, any time (does not count as the daily Short)
    python main.py --theme vikram_betaal            # an Indian story Short (see config/story_themes.json for all themes)
    python main.py --theme mahabharat --parts 2     # force Part 1 + Part 2 (Part 2 is made automatically the next day)

Where the idea comes from, in order: --idea / --topic (manual) > the next idea queued in KIRA > the weekday plan picks one.
Every idea goes through a production brief, a script draft, an editor pass and a length check (a Short must be <= 60 s).

One Short per IST day: a second run the same day exits quietly (this is what makes the retry schedule safe).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from engine import content_safety_check, notify, planner, script_writer, thumbnail_generator  # noqa: E402
from engine import idea_brief, kira_sync, pacing, topic_generator, voice_generator  # noqa: E402
from engine import cast, images, music, quality, script_lint, tts, voiceover  # noqa: E402
from engine import stories, story_pipeline, story_themes  # noqa: E402
from engine.scene_renderer import render_video  # noqa: E402
from engine.youtube_uploader import publish_video, upload_video  # noqa: E402

ROOT = Path(__file__).resolve().parent
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"
OUTPUT_DIR = ROOT / "output"
STATE_PATH = DATA_DIR / "state.json"
STORIES_PATH = DATA_DIR / "stories.json"


def load_json(path: Path, default: object) -> object:
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def load_settings() -> dict:
    p = CONFIG_DIR / "settings.json"
    if not p.is_file():
        p = CONFIG_DIR / "settings.example.json"
    return json.loads(p.read_text(encoding="utf-8"))


def save_state(state: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def already_posted(state: dict, day_key: str) -> bool:
    # extra trending Shorts never count as the day's Short, so they cannot block the daily one
    return any(v.get("ist_day") == day_key and not v.get("dry_run") and not v.get("extra") for v in state.get("videos", []))


def run(*, dry_run: bool, manual_topic: str | None, override_day: str | None = None, force: bool = False, idea_id: int | None = None, trending: bool = False, prepare: bool = False,
        theme_key: str | None = None, parts: int | None = None) -> dict | None:
    settings = load_settings()
    niche_config = topic_generator.load_niche_config(settings["niche"], CONFIG_DIR / "niches.json")
    state = load_json(STATE_PATH, {"videos": []})
    day_key = planner.ist_day_key()

    if not dry_run and not force and not trending and already_posted(state, day_key):
        print(f"Today's Short ({day_key}) already exists. Nothing to do (use --force to post another).")
        return None

    ready = OUTPUT_DIR / "ready" / "meta.json"
    pkg = load_json(ready, {})
    fresh = pkg.get("day_key") == day_key and Path(pkg.get("final_mp4", "")).is_file()
    if prepare and (fresh or already_posted(state, day_key)):
        return None
    if fresh and not (dry_run or manual_topic or trending or override_day or theme_key):
        print("Using the Short prepared earlier today.")
        record = _finish(pkg, settings, state, dry_run)
        ready.unlink()
        return record

    plan_file = CONFIG_DIR / settings.get("plan_file", "weekly_plan.json")
    catalog = story_themes.load_catalog()
    max_parts = int(settings.get("story_max_parts", 2))
    if trending:  # on-demand extra: a live trending topic, any time, as many as you like
        plan_entry = planner.trending_plan(CONFIG_DIR / "weekly_plan.json")
    else:
        plan_entry = planner.todays_plan(planner.load_plan(plan_file), override_day=override_day)

    # ---- Indian story Shorts: a due Part 2 > --theme > a story day in the plan > an idea that is clearly a story
    story_store = stories.load(STORIES_PATH)
    stories.expire_stale(story_store, day_key, DATA_DIR / "stories")
    due = None if (trending or theme_key or manual_topic) else stories.due_part(story_store, day_key)
    story_entry, story_idea = None, None
    if due:
        story_entry = story_themes.build_plan_entry(due["theme_key"], catalog, day="part2", max_parts=max_parts) if due.get("theme_key") in catalog else {"theme": due["theme"], "story_theme": due.get("theme_key", ""), "mode": "story", "music": "devotional"}
    elif theme_key:
        story_entry = story_themes.build_plan_entry(theme_key, catalog, max_parts=max_parts)
        story_idea = manual_topic
    elif not trending:
        if story_themes.is_story_entry(plan_entry):
            story_entry = story_themes.resolve_entry(plan_entry, catalog, max_parts=max_parts)
        queued = None if manual_topic else kira_sync.next_idea()
        idea_peek = manual_topic or (queued or {}).get("text")
        detected = story_themes.detect(idea_peek, catalog) if idea_peek else None
        if detected:
            story_entry = story_themes.build_plan_entry(detected, catalog, max_parts=max_parts)
            story_idea = idea_peek
            if queued:
                idea_id = queued["id"]  # so KIRA marks the queued idea as used
        elif story_entry and manual_topic:
            story_idea = manual_topic
    if story_entry:
        return _run_story(story_entry=story_entry, series=due, store=story_store, idea=story_idea, idea_id=idea_id, parts_hint=parts or (story_themes.parts_hint(story_idea or "") if story_idea else None),
                          settings=settings, state=state, day_key=day_key, dry_run=dry_run, prepare=prepare, ready=ready, manual=bool(manual_topic or theme_key), recent_topics=[v["topic"] for v in state["videos"][-30:]])
    theme = (plan_entry or {}).get("theme", "General")
    print(f"[0/7] {day_key} ({(plan_entry or {}).get('day', planner.day_name())}): {theme}")

    recent_topics = [v["topic"] for v in state["videos"][-30:]]
    gemini_key = os.environ["GEMINI_API_KEY"]

    target_seconds = settings.get("video_length_seconds_target", 45)
    source = "trending" if trending else "auto"
    if manual_topic:
        source, idea_text = ("queue" if idea_id else "manual"), manual_topic
    else:
        queued = None if trending else kira_sync.next_idea()  # a trending Short never uses up a queued idea
        if queued:
            source, idea_text, idea_id = "queue", queued["text"], queued["id"]
        else:
            picked = topic_generator.pick_topic(niche_config=niche_config, recent_topics=recent_topics, api_key=gemini_key, plan_entry=plan_entry)
            idea_text = f"{picked['topic']}. Angle: {picked['angle']}"
    print(f"[1/7] Idea ({source}): {idea_text[:120]!r}")

    brief = idea_brief.make_brief(idea=idea_text, niche_config=niche_config, plan_entry=plan_entry, target_seconds=target_seconds, api_key=gemini_key)
    topic_data = {"topic": brief["topic"], "angle": brief["angle"]}
    print(f"      Topic: {topic_data['topic']}")

    script = script_writer.write_script(
        topic=topic_data["topic"], angle=topic_data["angle"], niche_config=niche_config,
        target_seconds=target_seconds, api_key=gemini_key, plan_entry=plan_entry, brief=brief,
    )
    script, improved = script_writer.review_script(script, topic=topic_data["topic"], niche_config=niche_config, brief=brief, api_key=gemini_key)
    script, score, notes = quality.improve(script, api_key=gemini_key, minimum=float(settings.get("quality_min", 7.5)))
    print(f"      Quality: {score} {notes}")
    script = script_writer.finalize_metadata(script)
    left = script_lint.lint(script)
    if left:  # what the automatic checks still see (the Short goes on; the owner reviews it before it is public)
        print(f"      Script checks: {script_lint.score(left)}/10 | " + " | ".join(i["msg"][:90] for i in left[:3]))
    print(f"[2/7] Script: {len(script['scenes'])} scenes, title={script['title']!r}, editor pass={'improved' if improved else 'kept draft'}, ~{pacing.estimate_seconds(script['scenes']):.0f}s")

    run_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    work_dir = OUTPUT_DIR / run_id
    tts.narrate(
        api_key=gemini_key, scenes=script["scenes"], voice=settings["voice"].get("hi", "hi-IN-MadhurNeural"), work_dir=work_dir / "audio", rate=settings.get("voice_rate", "+0%"),
    )
    script["scenes"], dropped, total = pacing.trim_to_fit(script["scenes"])
    print(f"[3/7] Voice generated: {total:.1f}s" + (f" (dropped {dropped} filler scene(s) to stay under 60s)" if dropped else ""))
    too_long = total > 60

    cast.assign(script["scenes"], topic_data["topic"])  # who is on screen, how they feel, which animated backdrop fits the words
    credits = images.add_images(script["scenes"], work_dir / "images", gemini_key)
    if credits:
        script["description"] = (script["description"] + "\n\nImages:\n" + "\n".join(credits))[:4900]

    final_mp4 = render_video(
        scenes=script["scenes"], work_dir=work_dir / "render", out_mp4=work_dir / "final.mp4",
        fps=settings.get("fps", 30), resolution=(settings["resolution"]["width"], settings["resolution"]["height"]),
    )
    try:  # a music problem must never stop the Short
        final_mp4 = music.add_music(final_mp4, work_dir / "final_music.mp4", work_dir, volume=float(settings.get("music_volume", 0.22)), seed=int(run_id[-6:]))
    except Exception as e:  # noqa: BLE001
        print(f"      Music skipped ({type(e).__name__}: {str(e)[:200]})")
    print(f"[4/7] Rendered: {final_mp4}")

    thumbs = thumbnail_generator.generate_thumbnails(variant_texts=[script["title"]], out_dir=work_dir / "thumbnails")
    thumbnail_path = thumbs[0] if thumbs else None
    print(f"[5/7] Thumbnail: {thumbnail_path}")

    safety = content_safety_check.check_script_safety(
        title=script["title"], description=script["description"], scenes=script["scenes"], api_key=gemini_key,
    )
    print(f"[6/7] Safety: safe={safety['safe']} concerns={safety['concerns']}")

    pack = _export_script_pack(script, work_dir / "script_pack")
    pkg = {"day_key": day_key, "theme": theme, "topic_data": topic_data, "script": script, "script_pack": pack, "run_id": run_id, "final_mp4": final_mp4, "thumbnail_path": thumbnail_path, "safety": safety, "source": source, "idea_id": idea_id, "total": total, "score": score, "notes": notes, "trending": trending}
    if prepare:
        ready.parent.mkdir(parents=True, exist_ok=True)
        pkg["final_mp4"] = shutil.copy(final_mp4, ready.parent / "final.mp4")
        pkg["thumbnail_path"] = shutil.copy(thumbnail_path, ready.parent / "thumb.png") if thumbnail_path else None
        pkg["script_pack"] = _copy_pack(pack, ready.parent / "script_pack")
        ready.write_text(json.dumps(pkg, default=str), encoding="utf-8")
        print("Prepared. It will be uploaded at the usual time.")
        return None
    return _finish(pkg, settings, state, dry_run)


def _export_script_pack(script: dict, out_dir: Path, bible: dict | None = None) -> dict:
    """The separate layers as files (voiceover.txt = only the spoken words; onscreen.json; shotlist.json/md; characters.json for stories). Never stops a Short."""
    try:
        paths = voiceover.export(script, out_dir, bible)
        print(f"      Script pack: {out_dir} ({', '.join(sorted(paths))})")
        return paths
    except Exception as e:  # noqa: BLE001
        print(f"      Script pack skipped ({type(e).__name__}: {str(e)[:120]})")
        return {}


def _copy_pack(pack: dict, dest: Path) -> dict:
    """Keeps the script pack next to the prepared video (output/ready is what the workflow saves)."""
    out = {}
    try:
        dest.mkdir(parents=True, exist_ok=True)
        for name, path in pack.items():
            out[name] = shutil.copy(path, dest / name)
    except Exception as e:  # noqa: BLE001
        print(f"      Script pack copy skipped ({type(e).__name__})")
    return out


def _run_story(*, story_entry: dict, series: dict | None, store: dict, idea: str | None, idea_id: int | None, parts_hint: int | None, settings: dict, state: dict, day_key: str,
               dry_run: bool, prepare: bool, ready: Path, manual: bool, recent_topics: list[str]) -> dict | None:
    niche_config = topic_generator.load_niche_config(story_entry.get("niche", story_themes.STORY_NICHE), CONFIG_DIR / "niches.json")
    print(f"[0/7] {day_key}: {story_entry.get('theme')} (story mode)" + (" [Part 2 due]" if series else ""))
    queued = None
    if idea is None and not series and not manual:
        queued = kira_sync.next_idea()
        if queued and story_themes.detect(queued["text"], story_themes.load_catalog()):
            idea, idea_id = queued["text"], queued["id"]
    source = "queue" if idea_id else "manual" if (manual and idea) else "auto"
    run_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    pkg = story_pipeline.produce(
        settings=settings, niche_config=niche_config, plan_entry=story_entry, idea=idea, parts_hint=parts_hint, series=series, store=store, recent_topics=recent_topics, day_key=day_key,
        run_id=run_id, work_dir=OUTPUT_DIR / run_id, data_dir=DATA_DIR, api_key=os.environ["GEMINI_API_KEY"])
    pkg.update(day_key=day_key, run_id=run_id, source=source, idea_id=idea_id, trending=False)
    if prepare:
        ready.parent.mkdir(parents=True, exist_ok=True)
        pkg["final_mp4"] = shutil.copy(pkg["final_mp4"], ready.parent / "final.mp4")
        pkg["thumbnail_path"] = shutil.copy(pkg["thumbnail_path"], ready.parent / "thumb.png") if pkg["thumbnail_path"] else None
        pkg["script_pack"] = _copy_pack(pkg.get("script_pack") or {}, ready.parent / "script_pack")
        ready.write_text(json.dumps(pkg, default=str), encoding="utf-8")
        print("Prepared. It will be uploaded at the usual time.")
        return None
    return _finish(pkg, settings, state, dry_run)


def _finish(pkg: dict, settings: dict, state: dict, dry_run: bool) -> dict:
    day_key, theme, topic_data, script, run_id, final_mp4, thumbnail_path, safety, source, idea_id, total, score, notes, trending = (pkg[k] for k in ['day_key', 'theme', 'topic_data', 'script', 'run_id', 'final_mp4', 'thumbnail_path', 'safety', 'source', 'idea_id', 'total', 'score', 'notes', 'trending'])
    story = pkg.get("story")
    too_long = total > float(settings.get("story_max_seconds", 60)) + 2 if story else total > 60
    privacy_status = settings.get("privacy_status_on_upload", "public")
    review = settings.get("review_before_publish", True)
    if review:
        privacy_status = "private"
    if not safety["safe"]:
        privacy_status = "private"
        print(f"    -> not public (uploading private): {safety['reasoning']}")

    final_mp4, thumbnail_path = Path(final_mp4), Path(thumbnail_path) if thumbnail_path else None
    result = upload_video(
        client_id=os.environ["YOUTUBE_CLIENT_ID"], client_secret=os.environ["YOUTUBE_CLIENT_SECRET"],
        refresh_token=os.environ["YOUTUBE_REFRESH_TOKEN"], video_path=final_mp4, thumbnail_path=thumbnail_path,
        title=script["title"], description=script["description"], tags=script["tags"],
        category_id=settings.get("category_id", "28"), privacy_status=privacy_status, dry_run=dry_run,
    )
    video_id, actual_privacy = result if result else (None, privacy_status)
    print(f"[7/7] Upload: video_id={video_id} privacy={actual_privacy} dry_run={dry_run}")

    record = {
        "run_id": run_id, "ist_day": day_key, "theme": theme, "topic": topic_data["topic"], "title": script["title"],
        "video_id": video_id, "privacy_status": actual_privacy, "safety": safety, "dry_run": dry_run,
        "source": source, "extra": trending, "idea_id": idea_id, "seconds": round(total, 1),
        "created_at": datetime.now(timezone.utc).isoformat(), "quality": score, "notes": notes,
    }
    if story:
        record["story"] = {k: story[k] for k in ("series_id", "part", "parts_total")}
    state["videos"].append(record)
    state["videos"] = state["videos"][-200:]
    save_state(state)
    if story and not dry_run:  # remember the posted part so tomorrow's run makes Part 2 with the same characters
        store = stories.load(STORIES_PATH)
        story_pipeline.record_after_upload(store, story, video_id=video_id, day_key=day_key, title=script["title"], privacy=actual_privacy)
        stories.cleanup_finished(store, DATA_DIR / "stories")
        stories.save(STORIES_PATH, store)

    kira_sync.push(record)  # dashboard + Telegram history (no-op without KIRA_URL / INGEST_KEY)

    if not dry_run:
        link = f"https://youtu.be/{video_id}" if video_id else "(no id)"
        note = f"\nLambai {total:.0f}s: 60s se zyada, to yeh normal video ki tarah dikhega, Short shelf mein nahi." if too_long else ""
        if actual_privacy != "public":
            note = ("\nPrivate rahi: safety check ne roka." if not safety["safe"]
                    else "\nPrivate rahi: YouTube API project ka audit pass nahi hua hoga. YouTube Studio se public karo.")
        if review and safety["safe"]:
            note = f"\nReview ke liye private hai (quality {score}). Public karne ke liye /short review."
        src = {"manual": "aapke idea se", "queue": "aapke queue wale idea se", "auto": "theme se", "trending": "live trending topic se"}[source]
        head = "Extra Short" if trending else "Aaj ki Katha" if story else "Aaj ka Short"
        if story and story["parts_total"] > 1:
            note += f"\nPart {story['part']}/{story['parts_total']}" + (": Part 2 kal apne aap banega." if story["part"] < story["parts_total"] else ": kahani poori.")
        notify.telegram(f"{head} ({theme}, {src}): {script['title']}\n{link}\nPrivacy: {actual_privacy}{note}")
    return record


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--idea", default=None, help="your own idea for this Short (one line or a paragraph)")
    parser.add_argument("--idea-id", type=int, default=None, help="id of the KIRA queue idea this text came from (so KIRA marks it used)")
    parser.add_argument("--topic", default=None, help="same as --idea (older flag)")
    parser.add_argument("--day", default=None, help="mon..sun: use that day's theme")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--prepare", action="store_true", help="make today's Short now, upload later")
    parser.add_argument("--trending", action="store_true", help="extra Short on a live trending topic (any time; does not count as the daily Short)")
    parser.add_argument("--theme", default=None, help="Indian story theme key (mahabharat, ramayan, vikram_betaal, krishna_leela, shiv_katha, panchatantra ...)")
    parser.add_argument("--parts", type=int, choices=(1, 2), default=None, help="force a single Short (1) or Part 1 + Part 2 (2) for a story")
    parser.add_argument("--publish", default=None, help="video id of a reviewed private Short to make public")
    args = parser.parse_args()
    if args.publish:
        actual = publish_video(client_id=os.environ["YOUTUBE_CLIENT_ID"], client_secret=os.environ["YOUTUBE_CLIENT_SECRET"],
                               refresh_token=os.environ["YOUTUBE_REFRESH_TOKEN"], video_id=args.publish)
        kira_sync.push({"publish": True, "video_id": args.publish, "privacy_status": actual})
        notify.telegram(f"Short ab {actual} hai: https://youtu.be/{args.publish}" + ("" if actual == "public" else "\nYouTube ne public nahi hone diya (API project audit)."))
        return
    try:
        record = run(dry_run=args.dry_run, manual_topic=(args.idea or args.topic or "").strip()[:1500] or None, override_day=args.day or None, force=args.force, idea_id=args.idea_id, trending=args.trending, prepare=args.prepare, theme_key=args.theme, parts=args.parts)
    except Exception as e:
        notify.telegram(f"Aaj ka Short nahi ban paya, Boss: {type(e).__name__}: {str(e)[:300]}\nGitHub > Actions mein log dekho.")
        raise
    if record:
        print(json.dumps(record, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
