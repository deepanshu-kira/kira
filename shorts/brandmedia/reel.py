"""Reel assembly: one picture per scene (render.py), the Hindi voice for that scene (edge-tts, same engine as the Shorts), a slow zoom, then generated music ducked under the voice.
No downloads, so no copyright claims. The file is kept under ~18 MB because KIRA's Worker can only fetch Telegram files up to 20 MB."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import music, voice_generator  # noqa: E402

from . import render  # noqa: E402

VOICE = os.environ.get("BRAND_VOICE", "hi-IN-MadhurNeural")
RATE = os.environ.get("BRAND_VOICE_RATE", "+6%")
MAX_BYTES = 18_000_000
PAD, LAST_PAD = 0.45, 1.1


def _run(cmd: list[str]) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {r.stderr[-400:]}")


def _duration(p: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(p)], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def make_reel(scenes: list[dict], out: Path, work: Path, seed: int = 0) -> Path:
    """scenes: [{screen, sub, voice}]. BRAND_TEST_SILENT=1 (tests only) skips the network voice and uses 3 second silent scenes."""
    work.mkdir(parents=True, exist_ok=True)
    silent = os.environ.get("BRAND_TEST_SILENT") == "1"
    jobs = [(render.scene_html(sc, i, len(scenes)), work / f"s{i}.png", 1080, 1920, "png") for i, sc in enumerate(scenes)]
    render.screenshot_many(jobs)

    clips: list[Path] = []
    for i, sc in enumerate(scenes):
        mp3 = work / f"s{i}.mp3"
        if silent:
            _run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "3", str(mp3)])
        else:
            voice_generator.generate_scene_audio(text=sc["voice"], voice=VOICE, out_mp3=mp3, rate=RATE)
        dur = _duration(mp3) + (LAST_PAD if i == len(scenes) - 1 else PAD)
        clip = work / f"c{i}.mp4"
        frames = int(dur * 30) + 1
        vf = (f"[0:v]scale=1296:2304,zoompan=z='min(1+0.0009*on,1.14)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,format=yuv420p[v];"
              f"[1:a]aresample=48000,apad=pad_dur=2[a]")
        _run(["ffmpeg", "-y", "-framerate", "30", "-loop", "1", "-t", f"{dur:.2f}", "-i", str(work / f"s{i}.png"), "-i", str(mp3), "-filter_complex", vf,
              "-map", "[v]", "-map", "[a]", "-frames:v", str(frames), "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", str(clip)])
        clips.append(clip)

    lst = work / "list.txt"
    lst.write_text("".join(f"file '{c.resolve().as_posix()}'\n" for c in clips))
    joined = work / "joined.mp4"
    _run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(joined)])
    mixed = work / "mixed.mp4"
    music.add_music(joined, mixed, work, volume=float(os.environ.get("BRAND_MUSIC_VOLUME", "0.20")), seed=seed)
    final = mixed
    for crf in (27, 30, 33):  # the Worker can fetch at most 20 MB from Telegram
        if final.stat().st_size <= MAX_BYTES:
            break
        final = work / f"small{crf}.mp4"
        _run(["ffmpeg", "-y", "-i", str(mixed), "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(final)])
    out.parent.mkdir(parents=True, exist_ok=True)
    _run(["ffmpeg", "-y", "-i", str(final), "-c", "copy", "-movflags", "+faststart", str(out)])
    if out.stat().st_size > MAX_BYTES + 1_500_000:
        raise RuntimeError(f"reel too big for Telegram bot download: {out.stat().st_size} bytes")
    return out
