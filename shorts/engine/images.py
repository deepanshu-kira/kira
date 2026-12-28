"""One background per scene that needs one, chosen from what the scene is about: a freely licensed Wikimedia Commons picture (credited), else
original AI art. The script writer already gives each scene an `image_query` and an `art` line; only scenes without them cost an extra model call.
A missing picture is fine: the scene then shows its animated backdrop (templates/backdrops.js). Never blocks the Short."""
from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import llm

UA = {"user-agent": "KIRA-pipeline/1.0"}
FREE = ("public domain", "cc0", "cc by")
NO_PICTURE = {"code_snippet"}  # the code window must stay readable on the animated backdrop
MIN_WIDTH = 700


def _get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def _commons(query):
    q = urllib.parse.urlencode({"action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 12, "gsrsearch": query + " filetype:bitmap", "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": 1080})
    pages = json.loads(_get("https://commons.wikimedia.org/w/api.php?" + q)).get("query", {}).get("pages", {})
    for p in sorted(pages.values(), key=lambda p: p.get("index", 0)):
        infos = p.get("imageinfo") or []
        if not infos:
            continue
        info = infos[0]
        meta = info.get("extmetadata", {})
        lic = meta.get("LicenseShortName", {}).get("value", "")
        if not lic.lower().startswith(FREE) or re.search(r"-(nc|nd|sa)", lic, re.I):
            continue
        if int(info.get("width") or 0) < MIN_WIDTH or not info.get("thumburl"):
            continue  # too small to fill a phone screen sharply
        author = re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", "unknown")).strip()[:60]
        return _get(info["thumburl"]), f"{author} ({lic}) {info['descriptionurl']}"
    return None


def _ai(prompt, key):
    models = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-nano-banana-2.1,gemini-3.1-flash-lite-image").split(",")
    full = f"Vertical 9:16 original comic-book style background art, bold ink outlines, rich colour, dramatic lighting, empty space in the middle and lower third for a character: {prompt}. No text, no logos, no existing franchise characters."
    last = None
    for model in models:
        try:
            data = llm._post(f"{llm.API_ROOT}/{model}:generateContent", {"contents": [{"parts": [{"text": full}]}]}, key, 120)
            part = next(p for p in data["candidates"][0]["content"]["parts"] if "inlineData" in p)
            return base64.b64decode(part["inlineData"]["data"])
        except Exception as e:  # noqa: BLE001
            last = e
    raise last


def _plan_missing(scenes, key):
    """Scenes the writer gave no image_query/art: one model call for all of them."""
    need = [s for s in scenes if s.get("type") not in NO_PICTURE and not (s.get("image_query") or s.get("art"))]
    if not need:
        return
    try:
        items = llm.generate_json('For each narration give "search" (2-3 English words for a real photo or vintage art on Wikimedia Commons) and "art" (an original scene, no named characters). Reply ONLY JSON {"items":[{"search":"","art":""}]}\n' + json.dumps([s["narration"] for s in need], ensure_ascii=False), key, prefer_other=True)["items"]
    except Exception as e:  # noqa: BLE001
        print(f"      Image planning skipped ({type(e).__name__})")
        return
    for s, item in zip(need, items):
        if isinstance(item, dict):
            s["image_query"], s["art"] = str(item.get("search", ""))[:60], str(item.get("art", ""))[:240]


def _fetch_one(scene, i, work_dir, key):
    query, art = str(scene.get("image_query") or ""), str(scene.get("art") or "")
    blob, credit = None, None
    for q in dict.fromkeys([query, " ".join(query.split()[:2])]):  # the full query, then its first two words
        if not q:
            continue
        try:
            found = _commons(q)
        except Exception:  # noqa: BLE001
            found = None
        if found:
            blob, credit = found
            break
    if not blob and art:
        try:
            blob = _ai(art, key)
        except Exception:  # noqa: BLE001
            return i, None, None
    if not blob:
        return i, None, None
    mime_ext = ".png" if blob[:4] == b"\x89PNG" else ".jpg"
    path = work_dir / f"bg_{i:02d}{mime_ext}"
    path.write_bytes(blob)
    return i, str(_shrink(path)), credit


def _shrink(path):
    """Cuts a picture to 1440x2560 (all a 1080x1920 frame with zoom can show). Huge originals can crash the render tab. Keeps the original if ffmpeg cannot read it."""
    out = path.with_name(path.stem + "_fit.jpg")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(path), "-vf", "scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560", "-frames:v", "1", "-q:v", "3", str(out)]
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return path
    return out


def add_images(scenes, work_dir, key):
    """Sets scene["image_path"] (a file) for scenes that got a picture; returns the credits for the video description."""
    work_dir.mkdir(parents=True, exist_ok=True)
    _plan_missing(scenes, key)
    todo = [(i, s) for i, s in enumerate(scenes) if s.get("type") not in NO_PICTURE and (s.get("image_query") or s.get("art"))]
    credits = []
    with ThreadPoolExecutor(max_workers=3) as pool:  # network-bound: three at a time is quick and polite
        for i, path, credit in pool.map(lambda it: _fetch_one(it[1], it[0], work_dir, key), todo):
            if path:
                scenes[i]["image_path"] = path
                if credit:
                    credits.append(credit)
    print(f"      Pictures: {sum(1 for s in scenes if s.get('image_path'))}/{len(scenes)} scenes")
    return credits
