"""Pictures for story Shorts.

1. Reference sheets: each main character is drawn ONCE from the bible's fixed "look" (and saved with the series, so Part 2 reuses them).
2. Scene pictures: every scene's own image_prompt + the fixed look of the characters in it + their reference sheets as input images,
   so the same face, crown and clothes come back in every scene and in Part 2.
3. If a picture cannot be made (quota, safety block, network) the scene gets an original painted-sky fallback drawn by this code, so the Short is never blank.

Pictures are stored as JPEG files (scene["image_path"]); the renderer reads them, so nothing heavy sits in the saved package.
"""
from __future__ import annotations

import base64
import math
import os
import random
import shutil
import subprocess
import time
import zlib
from pathlib import Path
from typing import Any

from . import llm

IMG_W, IMG_H = 1296, 2304  # 1.2x the video frame: room to move the camera without losing sharpness
DEFAULT_STYLE = ("rich traditional Indian devotional illustration with cinematic lighting, painterly, inspired by Raja Ravi Varma oil paintings and modern concept art, "
                 "warm golden light, intricate jewellery and fabrics, highly detailed, expressive faces")
SCENE_PROMPT = ("{style}. Vertical 9:16 composition, the main subject in the middle 70% of the frame with the lower fifth calm and uncluttered (captions go there).\n"
                "SCENE: {scene}\n{cast}\n"
                "Mood: {mood}. No text, no letters, no writing, no watermark, no logo, no frame or border. Respectful, non-graphic, family friendly.")
SHEET_PROMPT = ("{style}. Full-length character reference portrait, vertical 9:16, the person standing front-facing and centred in a neutral, softly lit setting, whole body visible, "
                "clear face, exact outfit and ornaments.\nCHARACTER: {name}. {look}\nNo text, no watermark.")
MOOD_WORDS = {"divine": "sacred, radiant golden light", "battle": "intense, dramatic, smoky red-orange light", "sorrow": "sad, muted blue light", "mystery": "eerie, moonlit, misty",
              "joy": "bright, cheerful, colourful", "suspense": "tense, deep shadows, cold teal light", "calm": "peaceful, soft warm light"}
PAUSE_BETWEEN_CALLS = float(os.environ.get("STORY_IMAGE_PAUSE", "3"))


def _ffmpeg_jpeg(blob: bytes, out: Path, w: int, h: int, quality: int = 3) -> None:
    """Any picture the model returned -> a w x h cover-cropped JPEG file."""
    out.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}", "-frames:v", "1", "-q:v", str(quality), str(out)],
                       input=blob, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"image convert failed: {r.stderr[-200:].decode(errors='ignore')}")


def _image_request(parts: list[dict[str, Any]], key: str) -> bytes:
    """One image from the Gemini image model(s). Retries rate limits; raises when nothing came back."""
    models = [m.strip() for m in os.environ.get("GEMINI_IMAGE_MODEL", "gemini-nano-banana-2.1,gemini-3.1-flash-lite-image").split(",") if m.strip()]
    last: Exception | None = None
    for model in models:
        for cfg in ({"imageConfig": {"aspectRatio": "9:16"}}, None):  # some models reject the aspect hint: then ask without it
            for attempt in range(3):
                body: dict[str, Any] = {"contents": [{"parts": parts}]}
                if cfg:
                    body["generationConfig"] = cfg
                try:
                    data = llm._post(f"{llm.API_ROOT}/{model}:generateContent", body, key, 150)
                    part = next(p for p in data["candidates"][0]["content"]["parts"] if "inlineData" in p)
                    return base64.b64decode(part["inlineData"]["data"])
                except Exception as e:  # noqa: BLE001
                    last = e
                    code = getattr(e, "code", 0)
                    if code in (429, 500, 502, 503, 504) and attempt < 2:
                        time.sleep(20 * (attempt + 1))
                        continue
                    break
            if getattr(last, "code", 0) != 400:
                break  # only a 400 can mean "this config is not accepted"; otherwise go to the next model
    raise last or RuntimeError("no image returned")


def _inline(path: Path) -> dict[str, Any]:
    return {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(path.read_bytes()).decode()}}


def make_sheets(bible: dict[str, Any], sheets_dir: Path, key: str, *, max_sheets: int = 3, library_dir: Path | None = None,
                reuse: set[str] | None = None, save: set[str] | None = None) -> dict[str, Path]:
    """Reference picture per character (reuses files already saved by Part 1). Failures are skipped: that character is then drawn from text alone.
    Channel library (engine/characters.py): a picture saved in `library_dir` for a person in `reuse` is copied in instead of drawn again (so Krishna has one face
    in every story), and a newly drawn picture of a person in `save` is also kept in `library_dir` for the next story."""
    style = bible.get("art_style") or DEFAULT_STYLE
    sheets_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, Path] = {}
    made = 0
    for c in bible["characters"]:
        path = sheets_dir / f"{c['id']}.jpg"
        if path.is_file() and path.stat().st_size > 2000:
            out[c["id"]] = path
            continue
        shared = library_dir / f"{c['id']}.jpg" if library_dir else None
        if shared and reuse and c["id"] in reuse and shared.is_file() and shared.stat().st_size > 2000:
            shutil.copyfile(shared, path)  # the saved face of this person: never drawn twice
            out[c["id"]] = path
            continue
        if made >= max_sheets:
            continue
        try:
            blob = _image_request([{"text": SHEET_PROMPT.format(style=style, name=c["name"], look=c["look"])}], key)
            _ffmpeg_jpeg(blob, path, 576, 1024, quality=4)
            out[c["id"]] = path
            made += 1
            if shared and save and c["id"] in save:
                shared.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, shared)
            time.sleep(PAUSE_BETWEEN_CALLS)
        except Exception as e:  # noqa: BLE001
            print(f"      character sheet skipped for {c['name']} ({type(e).__name__})")
    return out


def scene_prompt(scene: dict[str, Any], bible: dict[str, Any]) -> str:
    by_id = {c["id"]: c for c in bible["characters"]}
    cast_lines = [f"- {by_id[i]['name']}: {by_id[i]['look']}" for i in scene.get("characters", []) if i in by_id]
    place = next((loc for loc in bible.get("locations", []) if loc["id"] == scene.get("location")), None)  # a recurring place is drawn the same way every time
    cast = ("CHARACTERS IN THIS PICTURE (draw them exactly like this and exactly like the reference images, same face, same clothes):\n" + "\n".join(cast_lines)) if cast_lines else "No named characters in this picture; keep any extra people unremarkable and respectful."
    if place:
        cast += f"\nPLACE (draw it exactly like this every time it appears): {place['name']}. {place['look']}"
    return SCENE_PROMPT.format(style=bible.get("art_style") or DEFAULT_STYLE, scene=scene["image_prompt"], cast=cast, mood=MOOD_WORDS.get(scene.get("mood", "calm"), "balanced"))


def make_scene_image(scene: dict[str, Any], bible: dict[str, Any], sheets: dict[str, Path], key: str, out: Path) -> None:
    parts: list[dict[str, Any]] = [{"text": scene_prompt(scene, bible)}]
    names = []
    for cid in scene.get("characters", [])[:3]:
        if cid in sheets:
            parts.append(_inline(sheets[cid]))
            names.append(next(c["name"] for c in bible["characters"] if c["id"] == cid))
    if names:
        parts[0]["text"] += "\nThe attached reference images show, in order: " + ", ".join(names) + ". Keep each of them identical to their reference."
    _ffmpeg_jpeg(_image_request(parts, key), out, IMG_W, IMG_H)


# ------------------------------------------------------------------ fallback painting (no network, no model)
SKIES = {
    "divine": ("#ffefb5", "#ff9d42", "#7a2a5b", "#fff3b0"), "battle": ("#ffb347", "#d6361f", "#2a0a14", "#ffd27a"), "sorrow": ("#a9b8d6", "#4b5d8f", "#161b3a", "#e8edf8"),
    "mystery": ("#3b2a6b", "#1a1546", "#05040f", "#dfe6ff"), "joy": ("#fff1a8", "#ffb86b", "#e0568a", "#fffbe0"), "suspense": ("#1f4b5a", "#0f2a38", "#04080f", "#cfe9ee"),
    "calm": ("#ffe2b8", "#f2a07b", "#5d3b6e", "#fff4d6"),
}


def fallback_art_svg(scene: dict[str, Any], seed: int, *, accent: str = "#ffd93d") -> str:
    """An original painted landscape (sky, sun or moon, mandala, hills, temple or trees, a standing silhouette), tinted by the scene's mood."""
    rnd = random.Random(zlib.crc32(f"{seed}{scene.get('narration', '')}".encode()))
    top, mid, low, glow = SKIES.get(scene.get("mood", "calm"), SKIES["calm"])
    night = scene.get("mood") in ("mystery", "suspense", "sorrow")
    cx, cy = rnd.choice((300, 540, 780)), rnd.randint(520, 760)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" width="1080" height="1920">',
             f'<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset=".55" stop-color="{mid}"/><stop offset="1" stop-color="{low}"/></linearGradient>'
             f'<radialGradient id="glow"><stop offset="0" stop-color="{glow}" stop-opacity=".95"/><stop offset=".35" stop-color="{glow}" stop-opacity=".35"/><stop offset="1" stop-color="{glow}" stop-opacity="0"/></radialGradient></defs>',
             '<rect width="1080" height="1920" fill="url(#sky)"/>']
    if night:
        parts.append("".join(f'<circle cx="{rnd.randint(0, 1080)}" cy="{rnd.randint(0, 900)}" r="{rnd.choice((1.5, 2, 3))}" fill="#fff" opacity="{rnd.uniform(.4, .95):.2f}"/>' for _ in range(70)))
    parts.append(f'<circle cx="{cx}" cy="{cy}" r="460" fill="url(#glow)"/><circle cx="{cx}" cy="{cy}" r="{rnd.randint(110, 150)}" fill="{glow}" opacity=".96"/>')
    petals = "".join(f'<ellipse cx="0" cy="-330" rx="34" ry="130" transform="rotate({k * 15})"/>' for k in range(24))
    parts.append(f'<g transform="translate({cx} {cy})" fill="none" stroke="{accent}" stroke-width="3" opacity=".22">{petals}<circle r="230"/><circle r="300"/><circle r="470"/></g>')
    if scene.get("mood") == "divine":
        parts.append(f'<g transform="translate({cx} {cy})" fill="#fff" opacity=".10">' + "".join(f'<path d="M0 0L-60 -1500H60Z" transform="rotate({k * 22.5})"/>' for k in range(16)) + "</g>")
    # hills (3 layers, far to near)
    for layer, (y0, shade) in enumerate(((1180, .35), (1330, .55), (1480, .8))):
        pts, x = [], -40
        while x < 1160:
            pts.append(f"{x},{y0 + rnd.randint(-90, 60) - layer * 10}")
            x += rnd.randint(110, 210)
        d = "M-40,1920 L" + " L".join(pts) + " L1160,1920Z"
        parts.append(f'<path d="{d}" fill="{low}" opacity="{shade}"/>')
    # a temple (shikhara) or a tree line on the middle hill
    tx = rnd.choice((190, 820))
    if scene.get("mood") in ("divine", "calm", "joy", "sorrow"):
        parts.append(f'<g transform="translate({tx} 1290)" fill="#140b24" opacity=".92"><rect x="-70" y="-60" width="140" height="120"/><path d="M-85 -60L0 -300L85 -60Z"/><rect x="-5" y="-340" width="10" height="50"/><path d="M5 -340l60 18l-60 18z" fill="{accent}"/></g>')
    else:
        for k in range(7):
            x = rnd.randint(40, 1040)
            h = rnd.randint(160, 330)
            parts.append(f'<g transform="translate({x} 1420)" fill="#0a0612" opacity=".9"><rect x="-8" y="-{h * .4:.0f}" width="16" height="{h * .45:.0f}"/><ellipse cx="0" cy="-{h * .62:.0f}" rx="{h * .28:.0f}" ry="{h * .42:.0f}"/></g>')
    # a standing figure with a crown, if the scene has characters
    if scene.get("characters"):
        fx = rnd.choice((330, 540, 760))
        parts.append(f'<g transform="translate({fx} 1560)" fill="#0d0716" opacity=".96"><path d="M-70 0L-40 -250L40 -250L70 0Z"/><circle cx="0" cy="-300" r="42"/><path d="M-36 -330L-24 -382L-8 -346L0 -392L8 -346L24 -382L36 -330Z" fill="{accent}"/></g>')
    parts.append(f'<rect y="1500" width="1080" height="420" fill="{low}" opacity=".55"/>')
    parts.append("</svg>")
    return "".join(parts)


def save_fallback(scene: dict[str, Any], seed: int, out: Path) -> None:
    """Writes the painted fallback as an SVG file next to where the JPEG would have gone; the renderer shows SVG files directly."""
    svg_path = out.with_suffix(".svg")
    svg_path.write_text(fallback_art_svg(scene, seed), encoding="utf-8")
    scene["image_path"] = str(svg_path)


def add_story_images(scenes: list[dict[str, Any]], bible: dict[str, Any], work_dir: Path, sheets_dir: Path, key: str | None, *, library_dir: Path | None = None,
                     shared_ids: set[str] | None = None) -> dict[str, int]:
    """Gives every scene an image_path. Returns counts {"ai": n, "fallback": m, "sheets": k}."""
    work_dir.mkdir(parents=True, exist_ok=True)
    sheets: dict[str, Path] = {}
    use_ai = bool(key) and os.environ.get("STORY_IMAGES", "ai") != "off"
    if use_ai:
        sheets = make_sheets(bible, sheets_dir, key, max_sheets=int(os.environ.get("STORY_SHEETS", "3")), library_dir=library_dir, reuse=shared_ids, save=shared_ids)
    ai = fb = 0
    ai_alive = use_ai
    for i, scene in enumerate(scenes):
        out = work_dir / f"scene_{i:02d}.jpg"
        if ai_alive:
            try:
                make_scene_image(scene, bible, sheets, key, out)  # type: ignore[arg-type]
                scene["image_path"] = str(out)
                ai += 1
                time.sleep(PAUSE_BETWEEN_CALLS)
                continue
            except Exception as e:  # noqa: BLE001
                print(f"      scene {i + 1} picture fell back to painted art ({type(e).__name__}: {str(e)[:120]})")
                if ai == 0 and i >= 1:  # two misses at the very start: the image model is down, stop spending time on it
                    ai_alive = False
        save_fallback(scene, i, out)
        fb += 1
    return {"ai": ai, "fallback": fb, "sheets": len(sheets)}
