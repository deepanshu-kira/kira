"""One background per scene: a freely licensed Wikimedia Commons picture (credited), else original AI art. Never blocks the Short."""
from __future__ import annotations

import base64
import json
import os
import re
import urllib.parse
import urllib.request

from . import llm

UA = {"user-agent": "KIRA-pipeline/1.0"}
FREE = ("public domain", "cc0", "cc by")


def _get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def _commons(query):
    q = urllib.parse.urlencode({"action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 8, "gsrsearch": query + " filetype:bitmap", "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": 1080})
    pages = json.loads(_get("https://commons.wikimedia.org/w/api.php?" + q)).get("query", {}).get("pages", {})
    for p in sorted(pages.values(), key=lambda p: p.get("index", 0)):
        info = p["imageinfo"][0]
        meta = info.get("extmetadata", {})
        lic = meta.get("LicenseShortName", {}).get("value", "")
        if lic.lower().startswith(FREE) and not re.search(r"-(nc|nd|sa)", lic, re.I):
            author = re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", "unknown")).strip()[:60]
            return _get(info["thumburl"]), f"{author} ({lic}) {info['descriptionurl']}"
    return None


def _ai(prompt, key):
    models = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-nano-banana-2.1,gemini-3.1-flash-lite-image").split(",")
    full = f"Vertical 9:16 original comic-book style background art: {prompt}. No text, no logos, no existing franchise characters."
    last = None
    for model in models:
        try:
            data = llm._post(f"{llm.API_ROOT}/{model}:generateContent", {"contents": [{"parts": [{"text": full}]}]}, key, 120)
            part = next(p for p in data["candidates"][0]["content"]["parts"] if "inlineData" in p)
            return base64.b64decode(part["inlineData"]["data"])
        except Exception as e:  # noqa: BLE001
            last = e
    raise last


def add_images(scenes, work_dir, key):
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        plan = llm.generate_json('For each narration give "search" (2-3 English words for a real photo or vintage art on Wikimedia Commons) and "art" (an original scene, no named characters). Reply ONLY JSON {"items":[{"search":"","art":""}]}\n' + json.dumps([s["narration"] for s in scenes], ensure_ascii=False), key, prefer_other=True)["items"]
    except Exception as e:  # noqa: BLE001
        print(f"      Images skipped ({type(e).__name__})")
        return []
    credits = []
    for i, (scene, item) in enumerate(zip(scenes, plan)):
        blob = None
        try:
            found = _commons(str(item.get("search", "")))
            if found:
                blob, credit = found
                credits.append(credit)
        except Exception:  # noqa: BLE001
            pass
        if not blob:
            try:
                blob = _ai(str(item.get("art", "")), key)
            except Exception:  # noqa: BLE001
                continue
        path = work_dir / f"bg_{i:02d}.img"
        path.write_bytes(blob)
        mime = "image/png" if blob[:4] == b"\x89PNG" else "image/jpeg"
        scene["image"] = f"data:{mime};base64,{base64.b64encode(blob).decode()}"
    return credits
