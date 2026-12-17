"""Generates thumbnail PNGs from a short punchy text, via the same
HTML-as-code technique as the video renderer. Free, no image-gen API."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

TEMPLATE_PATH = Path(__file__).resolve().parent.parent / "templates" / "thumbnail.html"


def generate_thumbnails(*, variant_texts: list[str], out_dir: Path) -> list[Path]:
    from playwright.sync_api import sync_playwright

    out_dir.mkdir(parents=True, exist_ok=True)
    launch_kwargs: dict[str, Any] = {}
    if os.environ.get("PLAYWRIGHT_CHROMIUM_PATH"):
        launch_kwargs["executable_path"] = os.environ["PLAYWRIGHT_CHROMIUM_PATH"]

    paths: list[Path] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**launch_kwargs)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto(TEMPLATE_PATH.as_uri())
        page.wait_for_function("window.setThumbnail !== undefined")
        for i, text in enumerate(variant_texts):
            page.evaluate("setThumbnail", {"text": text})
            out_path = out_dir / f"thumbnail_{i:02d}.png"
            page.screenshot(path=str(out_path))
            paths.append(out_path)
        browser.close()
    return paths


STORY_TEMPLATE_PATH = Path(__file__).resolve().parent.parent / "templates" / "story_thumb.html"


def generate_story_thumbnail(*, image_path: str, text: str, part_label: str, theme: str, out_path: Path) -> Path:
    """Story thumbnail: the most dramatic scene picture, big curiosity words, a gold PART badge."""
    from playwright.sync_api import sync_playwright

    from .scene_renderer import _data_uri

    out_path.parent.mkdir(parents=True, exist_ok=True)
    launch_kwargs: dict[str, Any] = {}
    if os.environ.get("PLAYWRIGHT_CHROMIUM_PATH"):
        launch_kwargs["executable_path"] = os.environ["PLAYWRIGHT_CHROMIUM_PATH"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**launch_kwargs)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto(STORY_TEMPLATE_PATH.as_uri())
        page.wait_for_function("window.setThumbnail !== undefined")
        page.evaluate("document.fonts.load('700 80px HindDev', 'कथा')")
        page.evaluate("setThumbnail", {"image": _data_uri(image_path), "text": text, "part_label": part_label, "theme": theme})
        page.screenshot(path=str(out_path))
        browser.close()
    return out_path
