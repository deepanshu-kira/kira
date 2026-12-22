"""AI background pictures for reels and photo cards (Gemini image model). Optional: with no image quota the animated dark backdrop is used, never a failure."""
from __future__ import annotations

import base64
import os
from pathlib import Path

from engine import llm

STYLE = ("Vertical cinematic illustration, soft 3D render look, deep dark background with warm orange accent light, one clear subject, calm empty space at the top and bottom. "
         "Indian setting where people or places appear. Absolutely no text, letters, logos, watermarks or real identifiable people. Scene: ")
MAX_PICTURES = 6


def _generate(prompt: str, key: str) -> bytes:
    last: Exception | None = None
    for model in os.environ.get("GEMINI_IMAGE_MODEL", "gemini-nano-banana-2.1,gemini-3.1-flash-lite-image").split(","):
        try:
            data = llm._post(f"{llm.API_ROOT}/{model.strip()}:generateContent", {"contents": [{"parts": [{"text": STYLE + prompt}]}]}, key, 90)
            return base64.b64decode(next(p for p in data["candidates"][0]["content"]["parts"] if "inlineData" in p)["inlineData"]["data"])
        except Exception as e:  # noqa: BLE001
            last = e
    raise last or RuntimeError("no image model")


def add(items: list[dict], work: Path, key: str) -> int:
    """Sets item["image_path"] for scenes that have an "art" line. Stops at the first failure (quota), so no time is wasted."""
    if not key or os.environ.get("BRAND_IMAGES", "1") == "0":
        return 0
    made = 0
    for i, it in enumerate(items):
        art = str(it.get("art") or "").strip()
        if not art or it.get("last") or made >= MAX_PICTURES:
            continue
        try:
            blob = _generate(art, key)
        except Exception as e:  # noqa: BLE001
            print(f"      Pictures stopped ({type(e).__name__} {getattr(e, 'code', '')}); plain animated backdrop instead")
            break
        path = work / f"bg_{i:02d}{'.png' if blob[:4] == bytes([0x89, 0x50, 0x4E, 0x47]) else '.jpg'}"
        path.write_bytes(blob)
        it["image_path"] = str(path)
        made += 1
    if made:
        print(f"      Pictures: {made} scene backgrounds")
    return made


def data_uri(path: str | None) -> str:
    if not path or not Path(path).is_file():
        return ""
    mime = "image/png" if str(path).endswith(".png") else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(Path(path).read_bytes()).decode()
