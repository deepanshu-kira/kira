"""Makes the Instagram photos and reels KIRA asks for. Run from the shorts/ folder:  python -m brandmedia.make [--dry] [--only photo|reel] [--manual photo|reel]

1. asks KIRA what is missing (/ingest/igmedia/plan): nothing is made when the autopilot is OFF or the stock is enough, so running it twice is harmless;
2. writes and draws each item (photo card = picture, reel = Hindi voice + slides + music);
3. gives each file to Boss's Telegram chat (silently) to get a file id, and registers it with KIRA, which then posts it at the daily times.
--manual photo|reel is Boss's own dashboard click: makes exactly ONE item of that kind (even while the autopilot is OFF) and registers it at the FRONT of the pool; nothing is posted.
--dry makes the files in output/brandmedia/ and uploads nothing (the plan is replaced by a sample if KIRA is not reachable)."""

from __future__ import annotations

import argparse
import os
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import notify  # noqa: E402

from . import backdrop, content, kira, render, unique  # noqa: E402
from .reel import VoiceUnavailable, make_reel  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "output" / "brandmedia"
SAMPLE = {"on": True, "brand": "ScaleAra: Indian growth agency (websites, social media, marketplaces, shop solutions).", "avoid": [],
          "briefs": [{"kind": "image", "pillar": "website", "title": "Website designing", "angle": "tips", "refs": {}, "n": 0}, {"kind": "video", "pillar": "marketing", "title": "Social media marketing", "angle": "tips", "refs": {}, "n": 0}]}


REEL_TRIES = 3


def fresh_reel(brief: dict, brand: str, avoid: list[str], used: list[str], idx: int) -> dict | None:
    """A reel script that does not repeat an earlier one, or None. Boss's own description is always followed (no check)."""
    own = bool(brief.get("brief") or brief.get("like"))
    for attempt in range(REEL_TRIES):
        c = content.reel(brief, brand, avoid, idx + attempt)
        if own or not unique.is_repeat(c["note"], used):
            used.append(c["note"])
            return c
        print(f"      try {attempt + 1} repeats an earlier reel: {c['note'][:70]}")
        avoid.insert(0, c["note"][:90])
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--only", choices=("photo", "reel"))
    ap.add_argument("--manual", choices=("photo", "reel"))
    ap.add_argument("--format", choices=("auto", "tips", "story"), default="auto", help="reel style: tips (Ara explains), story (business kahani with characters), auto (about 1 in 3 is a story)")
    a = ap.parse_args(argv)
    try:
        plan = kira.plan(a.manual)
    except Exception as e:  # noqa: BLE001
        if not a.dry:
            print(f"KIRA plan failed: {type(e).__name__}: {str(e)[:160]}")
            notify.telegram("Instagram auto media: KIRA se plan nahi mila. KIRA_URL / INGEST_KEY secrets check karo.")
            return 1
        plan = SAMPLE
    only = a.manual or a.only
    if a.format != "auto":
        for b in plan.get("briefs", []):
            b.setdefault("format", a.format)
    briefs = [b for b in plan.get("briefs", []) if not only or (b["kind"] == "image") == (only == "photo")][: 1 if a.manual else None]
    if not briefs:
        print(f"nothing to make ({plan.get('reason', 'no briefs')})")
        return 0
    made = failed = later = repeats = 0
    used = list(plan.get("used") or [])  # every reel made before: none of these is made again
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for i, b in enumerate(briefs):
        try:
            if b["kind"] == "image":
                c = content.photo(b, plan.get("brand", ""), plan.get("avoid", []), i)
                path = OUT / f"{stamp}-{i}-photo.jpg"
                pic = [{"art": c.get("art")}]
                OUT.mkdir(parents=True, exist_ok=True)
                backdrop.add(pic, OUT, os.environ.get("GEMINI_API_KEY", ""))
                tag = "ScaleAra" if b.get("brief") or b.get("like") else b["title"]
                render.screenshot_many([(render.card_html(c, tag, bg=backdrop.data_uri(pic[0].get("image_path"))), path, 1080, 1350, "jpeg")])
            else:
                c = fresh_reel(b, plan.get("brand", ""), plan.setdefault("avoid", []), used, i)
                if c is None:
                    repeats += 1
                    print(f"SKIPPED reel {b.get('pillar')}: every try repeated an earlier reel")
                    continue
                path = make_reel(c["scenes"], OUT / f"{stamp}-{i}-reel.mp4", OUT / f"work-{stamp}-{i}", seed=int(time.time()) % 97 + i, fmt=c.get("format", "tips"), tag=c.get("tag") or ("Kahani" if c.get("format") == "story" else b["title"]),
                                 end_card=c.get("end_card", True), cover=c.get("cover") or c["scenes"][0].get("screen", ""), backup_voice=bool(a.manual or a.dry or b.get("urgent")))
            print(f"made {path.name} ({path.stat().st_size // 1024} KB): {c['note'][:80]}")
            if not a.dry:
                res = kira.register(b["kind"], kira.to_telegram(b["kind"], path), c["note"], manual=bool(a.manual), cover=b["kind"] == "video")
                print(f"registered: {res}")
                if a.manual:
                    notify.telegram(f"{'Photo' if b['kind'] == 'image' else 'Reel'} taiyar hai. Dashboard > Instagram > Banao mein dekho aur \"Abhi post karo\" dabao.")
                plan.setdefault("avoid", []).insert(0, c["note"][:90])  # newest first: the prompts read the start of this list
            made += 1
        except VoiceUnavailable as e:
            later += 1
            print(f"LATER {b['kind']}: {e}")
        except content.DescriptionFailed as e:
            failed += 1
            print(f"FAILED description: {e}")
            notify.telegram("Instagram: AI abhi tumhare description se nahi likh payi, isliye koi generic post nahi banayi. Thodi der baad \"Rukavat hatao\" dabakar dobara banao.")
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f"FAILED {b['kind']} {b.get('pillar')}: {type(e).__name__}: {str(e)[:200]}")
            traceback.print_exc()
    if failed and a.manual:
        notify.telegram("Instagram: tumhari manual photo/reel nahi ban payi. GitHub Actions > Instagram auto media ka log dekho.")
    elif failed:
        notify.telegram(f"Instagram auto media: {failed} item nahi ban paye, {made} ban gaye. GitHub Actions > Instagram auto media ka log dekho.")
    if repeats and a.manual:
        notify.telegram("Instagram: AI baar baar purani reel jaisa hi likh rahi thi, isliye duplicate nahi banayi. Banao mein apna topic likhkar dobara try karo.")
    return 0 if made or ((later or repeats) and not failed) else 1


if __name__ == "__main__":
    raise SystemExit(main())
