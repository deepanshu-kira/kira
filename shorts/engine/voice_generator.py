"""Free text-to-speech via edge-tts, with word-level timing for caption sync.

edge-tts 7.x sends only SentenceBoundary unless boundary="WordBoundary" is requested (otherwise NO captions);
if no words arrive we spread the words over the audio. The service is sometimes flaky (403/timeouts): each scene is retried.
Microsoft changed its token scheme in 2026 (old edge-tts gets 403): keep `edge-tts>=7.3.1` in requirements.txt.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import time
from pathlib import Path
from typing import Any


async def _synthesize(text: str, voice: str, out_mp3: Path, rate: str, pitch: str = "+0Hz") -> list[dict[str, Any]]:
    import edge_tts

    try:
        communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary")
    except TypeError:  # edge-tts 6.x has no `boundary` argument and always sends words
        communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    words: list[dict[str, Any]] = []
    got_audio = False
    with open(out_mp3, "wb") as f:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                got_audio = True
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({"text": chunk["text"], "start": chunk["offset"] / 10_000_000, "end": (chunk["offset"] + chunk["duration"]) / 10_000_000})
    if not got_audio:
        raise RuntimeError("edge-tts returned no audio")
    return words


def _probe_duration_seconds(media_path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def spread_words(text: str, duration: float) -> list[dict[str, Any]]:
    """Fallback captions: spread the words evenly over the audio length."""
    ws = text.split()
    if not ws or duration <= 0:
        return []
    step = duration / len(ws)
    return [{"text": w, "start": i * step, "end": (i + 1) * step} for i, w in enumerate(ws)]


def generate_scene_audio(*, text: str, voice: str, out_mp3: Path, rate: str = "+0%", pitch: str = "+0Hz", attempts: int = 4) -> dict[str, Any]:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    last: Exception | None = None
    for i in range(attempts):
        try:
            words = asyncio.run(_synthesize(text, voice, out_mp3, rate, pitch))
            duration = _probe_duration_seconds(out_mp3)
            return {"duration_seconds": duration, "words": words or spread_words(text, duration)}
        except Exception as e:  # 403 / timeout / empty audio: wait and retry
            last = e
            time.sleep(min(2 ** i * 2, 15))
    raise RuntimeError(f"voice failed after {attempts} tries: {type(last).__name__}: {str(last)[:200]}")


def generate_all_scene_audio(*, scenes: list[dict[str, Any]], voice: str, work_dir: Path, rate: str = "+0%", pitch: str = "+0Hz") -> list[dict[str, Any]]:
    """Mutates and returns `scenes` with `audio_path`, `duration_seconds`, `words` added."""
    for i, scene in enumerate(scenes):
        out_mp3 = work_dir / f"scene_{i:02d}.mp3"
        timing = generate_scene_audio(text=scene["narration"], voice=voice, out_mp3=out_mp3, rate=rate, **({"pitch": pitch} if pitch != "+0Hz" else {}))
        scene["audio_path"] = str(out_mp3)
        scene["duration_seconds"] = timing["duration_seconds"]
        scene["words"] = timing["words"]
    return scenes


if __name__ == "__main__":
    import sys

    text = sys.argv[1] if len(sys.argv) > 1 else "This is a test of the free voice engine."
    voice = sys.argv[2] if len(sys.argv) > 2 else "en-US-GuyNeural"
    print(json.dumps(generate_scene_audio(text=text, voice=voice, out_mp3=Path("output/_voice_test.mp3")), indent=2))
