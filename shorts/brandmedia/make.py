"""Makes the Instagram photos and reels KIRA asks for. Run from the shorts/ folder:  python -m brandmedia.make [--dry] [--only photo|reel]

1. asks KIRA what is missing (/ingest/igmedia/plan): nothing is made when the autopilot is OFF or the stock is enough, so running it twice is harmless;
2. writes and draws each item (photo card = picture, reel = Hindi voice + slides + music);
3. gives each file to Boss's Telegram chat (silently) to get a file id, and registers it with KIRA, which then posts it at the daily times.
--dry makes the files in output/brandmedia/ and uploads nothing (the plan is replaced by a sample if KIRA is not reachable)."""

from __future__ import annotations

import argparse
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import notify  # noqa: E402

from . import content, kira, render  # noqa: E402
from .reel import make_reel  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "output" / "brandmedia"
SAMPLE = {"on": True, "brand": "Scaleara: Indian growth agency (websites, social media, marketplaces, shop solutions).", "avoid": [],
          "briefs": [{"kind": "image", "pillar": "website", "title": "Website designing", "angle": "tips", "refs": {}, "n": 0}, {"kind": "video", "pillar": "marketing", "title": "Social media marketing", "angle": "tips", "refs": {}, "n": 0}]}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--only", choices=("photo", "reel"))
    a = ap.parse_args(argv)
    try:
        plan = kira.plan()
    except Exception as e:  # noqa: BLE001
        if not a.dry:
            print(f"KIRA plan failed: {type(e).__name__}: {str(e)[:160]}")
            notify.telegram("Instagram auto media: KIRA se plan nahi mila. KIRA_URL / INGEST_KEY secrets check karo.")
            return 1
        plan = SAMPLE
    briefs = [b for b in plan.get("briefs", []) if not a.only or (b["kind"] == "image") == (a.only == "photo")]
    if not briefs:
        print(f"nothing to make ({plan.get('reason', 'no briefs')})")
        return 0
    made = failed = 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for i, b in enumerate(briefs):
        try:
            if b["kind"] == "image":
                c = content.photo(b, plan.get("brand", ""), plan.get("avoid", []), i)
                path = OUT / f"{stamp}-{i}-photo.jpg"
                render.screenshot_many([(render.card_html(c, b["title"]), path, 1080, 1350, "jpeg")])
            else:
                c = content.reel(b, plan.get("brand", ""), plan.get("avoid", []), i)
                path = make_reel(c["scenes"], OUT / f"{stamp}-{i}-reel.mp4", OUT / f"work-{stamp}-{i}", seed=int(time.time()) % 97 + i)
            print(f"made {path.name} ({path.stat().st_size // 1024} KB): {c['note'][:80]}")
            if not a.dry:
                res = kira.register(b["kind"], kira.to_telegram(b["kind"], path), c["note"])
                print(f"registered: {res}")
                plan.setdefault("avoid", []).append(c["note"][:90])
            made += 1
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f"FAILED {b['kind']} {b.get('pillar')}: {type(e).__name__}: {str(e)[:200]}")
            traceback.print_exc()
    if failed:
        notify.telegram(f"Instagram auto media: {failed} item nahi ban paye, {made} ban gaye. GitHub Actions > Instagram auto media ka log dekho.")
    return 0 if made else 1


if __name__ == "__main__":
    raise SystemExit(main())
