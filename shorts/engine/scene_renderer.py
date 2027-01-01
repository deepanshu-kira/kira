"""Renders scenes to a final MP4: HTML/CSS/JS scenes -> Playwright frame capture -> ffmpeg assembly.

This is the "treat the edit as code" technique: templates/scene.html exposes a
`renderFrame(t)` JS function; we drive it frame-by-frame from Python and
screenshot each frame, so renders never drift from what the code describes.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from . import cast as cast_mod
from .beats import time_beats
from .captions import chunk_words

TEMPLATE_PATH = Path(__file__).resolve().parent.parent / "templates" / "scene.html"
TAIL_PAD_SECONDS = 0.15  # equal to pacing.TAIL_PAD_SECONDS; the voice clip already ends with its own short natural breath (engine/pace.py)


def _run(cmd: list[str]) -> None:
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd)}\n{result.stderr}")


def _render_scene_frames(
    page: Any, scene: dict[str, Any], frames_dir: Path, fps: int
) -> int:
    frames_dir.mkdir(parents=True, exist_ok=True)
    page.evaluate("setScene", scene)
    page.evaluate("document.getElementById('photo').decode().catch(() => {})")
    duration = float(scene["duration_seconds"]) + TAIL_PAD_SECONDS
    num_frames = max(1, math.ceil(duration * fps))
    for i in range(num_frames):
        t = i / fps
        page.evaluate(f"renderFrame({t})")
        page.screenshot(path=str(frames_dir / f"frame_{i:05d}.jpg"), type="jpeg", quality=92)
    return num_frames


def _stream_scene(page: Any, scene: dict[str, Any], audio_path: Path, fps: int, out_mp4: Path, seconds: float) -> None:
    """Pipes every frame straight into ffmpeg (no thousands of JPEGs on disk: faster, and a failed scene cannot leave junk behind)."""
    page.evaluate("setScene", scene)
    page.evaluate("Promise.all([document.fonts.ready, document.getElementById('photo').decode().catch(() => {})])")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "image2pipe", "-framerate", str(fps), "-c:v", "mjpeg", "-i", "-",
        "-i", str(audio_path),
        "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-tune", "animation", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", str(fps),
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-af", "apad", "-t", f"{seconds:.3f}", "-movflags", "+faststart",
        str(out_mp4),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        for i in range(max(1, math.ceil(seconds * fps))):
            page.evaluate(f"renderFrame({i / fps})")
            proc.stdin.write(page.screenshot(type="jpeg", quality=95))  # type: ignore[union-attr]
        proc.stdin.close()  # type: ignore[union-attr]
        err = proc.stderr.read().decode(errors="replace")  # type: ignore[union-attr]
        if proc.wait() != 0:
            raise RuntimeError(f"ffmpeg failed for {out_mp4.name}:\n{err[-1500:]}")
    except BrokenPipeError:
        raise RuntimeError(f"ffmpeg stopped early for {out_mp4.name}:\n{proc.stderr.read().decode(errors='replace')[-1500:]}") from None  # type: ignore[union-attr]
    finally:
        if proc.poll() is None:
            proc.kill()


def _assemble_scene_video(
    *, frames_dir: Path, audio_path: Path, fps: int, out_mp4: Path, seconds: float | None = None
) -> None:
    """`seconds` (story Shorts): the scene is exactly that long; the voice is padded with silence to fill it (the picture holds after the last word)."""
    exact = ["-af", "apad", "-t", f"{seconds:.3f}"] if seconds else ["-shortest"]
    _run([
        "ffmpeg", "-y",
        "-framerate", str(fps),
        "-i", str(frames_dir / "frame_%05d.jpg"),
        "-i", str(audio_path),
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        *exact,
        str(out_mp4),
    ])


def _concat_videos(scene_videos: list[Path], out_mp4: Path, work_dir: Path) -> None:
    concat_list = work_dir / "concat_list.txt"
    concat_list.write_text(
        "\n".join(f"file '{p.resolve()}'" for p in scene_videos), encoding="utf-8"
    )
    _run([
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0",
        "-i", str(concat_list),
        "-c", "copy",
        str(out_mp4),
    ])


LAUNCH_ARGS = ["--disable-dev-shm-usage", "--disable-gpu"]  # CI runners have little shared memory: the usual cause of a dead tab
SCENE_TRIES = 3


def _with_fresh_browser(pw: Any, launch_kwargs: dict[str, Any], resolution: tuple[int, int], template: Path, ready_js: str, fonts_js: list[str], work: Any, label: str) -> None:
    """Runs work(page, attempt) in its own browser. If Chromium's tab dies, starts a new browser and tries that one scene again."""
    for attempt in range(1, SCENE_TRIES + 1):
        browser = None
        try:
            browser = pw.chromium.launch(**{**launch_kwargs, "args": LAUNCH_ARGS})
            page = browser.new_page(viewport={"width": resolution[0], "height": resolution[1]})
            page.goto(template.as_uri())
            page.wait_for_function(ready_js)
            for js in fonts_js:
                page.evaluate(js)
            work(page, attempt)
            return
        except Exception as e:  # noqa: BLE001
            if attempt == SCENE_TRIES:
                raise
            print(f"      {label}: render failed ({type(e).__name__}: {str(e)[:160]}); trying again with a new browser")
        finally:
            if browser is not None:
                try:
                    browser.close()
                except Exception:  # noqa: BLE001
                    pass


def _saved_cast_payload(scene: dict[str, Any]) -> dict[str, Any]:
    """The drawing style and the name of every saved (library) character on this scene, for the page: {"styles": {id: style}, "names": {id: name}}."""
    c = scene.get("cast") or {}
    styles, names = {}, {}
    for cid in (c.get("character"), c.get("second")):
        prof = cast_mod.CUSTOM.get(cid) if cid else None
        if prof and prof.get("style"):
            styles[cid], names[cid] = prof["style"], prof.get("name", cid)
    return {"styles": styles, "names": names}


def render_video(
    *,
    scenes: list[dict[str, Any]],
    work_dir: Path,
    out_mp4: Path,
    fps: int = 30,
    resolution: tuple[int, int] = (1080, 1920),
) -> Path:
    """`scenes` must already have `audio_path`, `duration_seconds`, `words` set
    (see engine.voice_generator.generate_all_scene_audio)."""
    from playwright.sync_api import sync_playwright

    work_dir.mkdir(parents=True, exist_ok=True)
    scene_videos: list[Path] = []

    # PLAYWRIGHT_CHROMIUM_PATH lets a local dev shell reuse a pre-installed
    # browser whose revision doesn't match this pip package (e.g. a shared
    # sandbox image). Leave unset in CI/GitHub Actions: `playwright install
    # chromium` there installs the exact matching revision and default
    # discovery just works.
    launch_kwargs: dict[str, Any] = {}
    if os.environ.get("PLAYWRIGHT_CHROMIUM_PATH"):
        launch_kwargs["executable_path"] = os.environ["PLAYWRIGHT_CHROMIUM_PATH"]

    if any("cast" not in sc for sc in scenes):
        cast_mod.assign(scenes)  # whoever called us without a cast still gets characters and backdrops

    intro = cast_mod.intros(cast_mod.cast_sheet(scenes))  # first appearance of each character: a name tag with their role
    with sync_playwright() as pw:
        for i, scene in enumerate(scenes):
            image = _data_uri(scene.get("image_path")) or scene.get("image") or ""
            payload = {**{k: v for k, v in scene.items() if k != "image_path"}, "image": image, "index": i, "total": len(scenes), "beats": time_beats(scene),
                       "captions": chunk_words(scene.get("words") or [], float(scene["duration_seconds"]))}
            payload.update(_saved_cast_payload(scene))
            payload["intro"] = intro.get(i + 1, {})
            scene_mp4 = work_dir / f"scene_{i:02d}" / "scene.mp4"

            def work(page: Any, attempt: int) -> None:
                data = {**payload, "image": ""} if attempt == SCENE_TRIES else payload  # last try: without the photo, on the animated backdrop
                _stream_scene(page, data, Path(scene["audio_path"]), fps, scene_mp4, float(scene["duration_seconds"]) + TAIL_PAD_SECONDS)

            _with_fresh_browser(pw, launch_kwargs, resolution, TEMPLATE_PATH,
                                "window.renderFrame !== undefined && window.drawCharacter !== undefined && window.BACKDROPS !== undefined",
                                ["document.fonts.load('90px Shout')", "document.fonts.load('700 66px HindCap', 'क')"], work, f"Scene {i + 1}")
            scene_videos.append(scene_mp4)

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    _concat_videos(scene_videos, out_mp4, work_dir)
    return out_mp4


STORY_TEMPLATE_PATH = Path(__file__).resolve().parent.parent / "templates" / "story_scene.html"
STORY_TAIL_PAD = 0.12  # the voice files already keep a natural pause at the end
END_CARD_SECONDS = 3.0


def _data_uri(path: str | None) -> str:
    """A picture file as a data: URI (JPEG, PNG or SVG), so the page needs no file access."""
    import base64

    if not path or not Path(path).is_file() or Path(path).stat().st_size == 0:
        return ""
    p = Path(path)
    mime = "image/svg+xml" if p.suffix.lower() == ".svg" else "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
    return f"data:{mime};base64,{base64.b64encode(p.read_bytes()).decode()}"


def story_lengths(scenes: list[dict[str, Any]], end_seconds: float = END_CARD_SECONDS) -> list[float]:
    """How long each scene stays on screen: its voice + a short pad; the last scene holds an extra beat so the end card can be read."""
    out = [float(s["duration_seconds"]) + STORY_TAIL_PAD for s in scenes]
    if out:
        out[-1] += max(0.0, end_seconds - 1.4)
    return out


CAMERA_MOVES = ("zoom_in", "pan_left", "zoom_out", "pan_right", "tilt_up", "tilt_down")


def vary_cameras(scenes: list[dict[str, Any]]) -> list[str]:
    """One camera move per scene, never the same move twice in a row (repeats make a Short look like a slideshow)."""
    out: list[str] = []
    for i, scene in enumerate(scenes):
        move = scene.get("camera") or "zoom_in"
        if out and move == out[-1]:
            move = next(m for k in range(len(CAMERA_MOVES)) if (m := CAMERA_MOVES[(i + k) % len(CAMERA_MOVES)]) != out[-1])
        out.append(move)
    return out


def render_story(
    *,
    scenes: list[dict[str, Any]],
    meta: dict[str, Any],
    work_dir: Path,
    out_mp4: Path,
    fps: int = 30,
    resolution: tuple[int, int] = (1080, 1920),
) -> Path:
    """Story Shorts: illustrated scenes (scene["image_path"]) with camera moves, mood effects, karaoke captions and a Part 1/2 end card.

    `meta`: part, parts_total, theme_label, title_hi, title_en, moral. Scenes need audio_path, duration_seconds, captions, camera, mood."""
    from playwright.sync_api import sync_playwright

    work_dir.mkdir(parents=True, exist_ok=True)
    lengths = story_lengths(scenes)
    cameras = vary_cameras(scenes)
    launch_kwargs: dict[str, Any] = {}
    if os.environ.get("PLAYWRIGHT_CHROMIUM_PATH"):
        launch_kwargs["executable_path"] = os.environ["PLAYWRIGHT_CHROMIUM_PATH"]
    last_kind = "next" if (meta["parts_total"] > 1 and meta["part"] < meta["parts_total"]) else "moral"
    scene_videos: list[Path] = []
    with sync_playwright() as pw:
        for i, scene in enumerate(scenes):
            prev = scenes[i - 1] if i else None
            is_last = i == len(scenes) - 1
            payload = {
                "index": i, "total": len(scenes), "image": _data_uri(scene.get("image_path")), "prev_image": _data_uri(prev.get("image_path")) if prev else "",
                "prev_camera": cameras[i - 1] if i else "", "camera": cameras[i], "mood": scene.get("mood", "calm"), "length": lengths[i],
                "captions": scene.get("captions", []), "end_kind": last_kind if is_last else "none", "end_seconds": END_CARD_SECONDS, **meta,
            }
            frames_dir = work_dir / f"scene_{i:02d}" / "frames"

            def work(page: Any, attempt: int) -> None:
                shutil.rmtree(frames_dir, ignore_errors=True)
                frames_dir.mkdir(parents=True, exist_ok=True)
                page.evaluate("setScene", payload)
                for f in range(max(1, math.ceil(lengths[i] * fps))):
                    page.evaluate(f"renderFrame({f / fps})")
                    page.screenshot(path=str(frames_dir / f"frame_{f:05d}.jpg"), type="jpeg", quality=92)

            _with_fresh_browser(pw, launch_kwargs, resolution, STORY_TEMPLATE_PATH, "window.renderFrame !== undefined",
                                ["Promise.all([document.fonts.load('700 80px HindDev', 'कथा'), document.fonts.load('600 40px HindDev', 'कथा'), document.fonts.load('700 40px HindLat', 'Part 1'), document.fonts.load('400 100px TiroDev', 'कथा')])"],
                                work, f"Scene {i + 1}")
            scene_mp4 = work_dir / f"scene_{i:02d}" / "scene.mp4"
            _assemble_scene_video(frames_dir=frames_dir, audio_path=Path(scene["audio_path"]), fps=fps, out_mp4=scene_mp4, seconds=lengths[i])
            scene_videos.append(scene_mp4)
            shutil.rmtree(frames_dir, ignore_errors=True)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    _concat_videos(scene_videos, out_mp4, work_dir)
    return out_mp4


if __name__ == "__main__":
    # Smoke test: renders a 2-scene video from placeholder data, no network needed
    # if silent placeholder audio files are supplied externally. See scripts/smoke_test.py.
    import sys

    scenes_path = Path(sys.argv[1])
    scenes = json.loads(scenes_path.read_text(encoding="utf-8"))
    out = render_video(
        scenes=scenes,
        work_dir=Path("output/_render_work"),
        out_mp4=Path("output/_smoke_test.mp4"),
    )
    print(f"Rendered: {out}")
