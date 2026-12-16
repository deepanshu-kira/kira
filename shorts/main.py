"""Orchestrator: plan -> topic -> script -> voice -> render -> thumbnail -> safety check -> upload -> report.

    python main.py                  # today's themed Short (IST weekday), publishes
    python main.py --dry-run        # everything except the real YouTube upload
    python main.py --idea "..."     # make a Short from your own idea (one line or a paragraph)
    python main.py --topic "..."    # same as --idea (older flag)
    python main.py --day thu        # use Thursday's theme today (testing)
    python main.py --force          # post even if today's Short already exists
    python main.py --trending       # EXTRA Short on a live trending topic, any time (does not count as the daily Short)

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
from engine import images, music, quality, tts  # noqa: E402
from engine.scene_renderer import render_video  # noqa: E402
from engine.youtube_uploader import publish_video, upload_video  # noqa: E402

ROOT = Path(__file__).resolve().parent
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"
OUTPUT_DIR = ROOT / "output"
STATE_PATH = DATA_DIR / "state.json"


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


def run(*, dry_run: bool, manual_topic: str | None, override_day: str | None = None, force: bool = False, idea_id: int | None = None, trending: bool = False, prepare: bool = False) -> dict | None:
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
    if fresh and not (dry_run or manual_topic or trending or override_day):
        print("Using the Short prepared earlier today.")
        record = _finish(pkg, settings, state, dry_run)
        ready.unlink()
        return record

    if trending:  # on-demand extra: a live trending topic, any time, as many as you like
        plan_entry = planner.trending_plan(CONFIG_DIR / "weekly_plan.json")
    else:
        plan_entry = planner.todays_plan(planner.load_plan(CONFIG_DIR / "weekly_plan.json"), override_day=override_day)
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
    print(f"[2/7] Script: {len(script['scenes'])} scenes, title={script['title']!r}, editor pass={'improved' if improved else 'kept draft'}, ~{pacing.estimate_seconds(script['scenes']):.0f}s")

    run_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    work_dir = OUTPUT_DIR / run_id
    tts.narrate(
        api_key=gemini_key, scenes=script["scenes"], voice=settings["voice"].get("hi", "hi-IN-MadhurNeural"), work_dir=work_dir / "audio", rate=settings.get("voice_rate", "+0%"),
    )
    script["scenes"], dropped, total = pacing.trim_to_fit(script["scenes"])
    print(f"[3/7] Voice generated: {total:.1f}s" + (f" (dropped {dropped} filler scene(s) to stay under 60s)" if dropped else ""))
    too_long = total > 60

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

    pkg = {"day_key": day_key, "theme": theme, "topic_data": topic_data, "script": script, "run_id": run_id, "final_mp4": final_mp4, "thumbnail_path": thumbnail_path, "safety": safety, "source": source, "idea_id": idea_id, "total": total, "score": score, "notes": notes, "trending": trending}
    if prepare:
        ready.parent.mkdir(parents=True, exist_ok=True)
        pkg["final_mp4"] = shutil.copy(final_mp4, ready.parent / "final.mp4")
        pkg["thumbnail_path"] = shutil.copy(thumbnail_path, ready.parent / "thumb.png") if thumbnail_path else None
        ready.write_text(json.dumps(pkg, default=str), encoding="utf-8")
        print("Prepared. It will be uploaded at the usual time.")
        return None
    return _finish(pkg, settings, state, dry_run)


def _finish(pkg: dict, settings: dict, state: dict, dry_run: bool) -> dict:
    day_key, theme, topic_data, script, run_id, final_mp4, thumbnail_path, safety, source, idea_id, total, score, notes, trending = (pkg[k] for k in ['day_key', 'theme', 'topic_data', 'script', 'run_id', 'final_mp4', 'thumbnail_path', 'safety', 'source', 'idea_id', 'total', 'score', 'notes', 'trending'])
    too_long = total > 60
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
    state["videos"].append(record)
    state["videos"] = state["videos"][-200:]
    save_state(state)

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
        head = "Extra Short" if trending else "Aaj ka Short"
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
    parser.add_argument("--publish", default=None, help="video id of a reviewed private Short to make public")
    args = parser.parse_args()
    if args.publish:
        actual = publish_video(client_id=os.environ["YOUTUBE_CLIENT_ID"], client_secret=os.environ["YOUTUBE_CLIENT_SECRET"],
                               refresh_token=os.environ["YOUTUBE_REFRESH_TOKEN"], video_id=args.publish)
        kira_sync.push({"publish": True, "video_id": args.publish, "privacy_status": actual})
        notify.telegram(f"Short ab {actual} hai: https://youtu.be/{args.publish}" + ("" if actual == "public" else "\nYouTube ne public nahi hone diya (API project audit)."))
        return
    try:
        record = run(dry_run=args.dry_run, manual_topic=(args.idea or args.topic or "").strip()[:1500] or None, override_day=args.day or None, force=args.force, idea_id=args.idea_id, trending=args.trending, prepare=args.prepare)
    except Exception as e:
        notify.telegram(f"Aaj ka Short nahi ban paya, Boss: {type(e).__name__}: {str(e)[:300]}\nGitHub > Actions mein log dekho.")
        raise
    if record:
        print(json.dumps(record, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
