"""ScaleAra Reels: a real animated MP4 (H.264 + AAC, 1080x1920, 30 fps), made in ONE continuous render.

Picture: templates/brand_reel.html is driven frame by frame (Playwright) and every frame goes straight into ONE ffmpeg encode, so there is no
slideshow, no per-scene joins and no stripes. The ScaleAra wordmark, animated title words, karaoke captions, a growth-bars motif and the
characters (Ara, Raju bhaiya, Meera: templates/biz_characters.js) that blink, breathe and move their mouth with the REAL word times.
Voice: the SAME voice engine as the YouTube Shorts (engine/tts.py: Gemini TTS, one narrator for the whole video, natural pace, even speed and
loudness, edge-tts fallback for the whole video). No slow padding between scenes.
Music: generated (engine/music.py), ducked under the voice. No downloads, so no copyright claims.
Afterwards the file is CHECKED (ffprobe + a full decode + a look at one frame); a broken file raises instead of being sent.
The file is kept under ~18 MB because KIRA's Worker can only fetch Telegram files up to 20 MB."""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import music, tts, voice_generator, voiceprefs  # noqa: E402

from . import backdrop, render, voice as take, voicelayer  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "templates" / "brand_reel.html"
CONFIG = ROOT / "config"
W, H, FPS = 1080, 1920, 30
MAX_BYTES = 18_000_000
GAP = 0.04  # seconds between two lines: the voice pieces already end with their own tiny natural breath (engine/pace.py)
MIN_SCENE = 1.5
END_HOLD = 1.7  # the closing card stays this long after the last word
COVER_EMOTION = "surprised"
WHO = ("ara", "raju", "meera")
EMOTIONS = ("neutral", "happy", "worried", "surprised", "thinking")


def _run(cmd: list[str]) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {r.stderr[-500:]}")


def _settings() -> dict[str, Any]:
    for name in ("settings.json", "settings.example.json"):
        p = CONFIG / name
        if p.is_file():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except ValueError:
                continue
    return {}


def spoken(text: str) -> str:
    """The brand is said as two words, the way people say it: Scale Ara."""
    t = re.sub(r"स्केलियारा|स्केलआरा|स्केलारा|स्केल-आरा|ScaleAra|Scaleara|SCALEARA", "स्केल आरा", str(text or ""))
    return " ".join(t.split())


def prepare(scenes: list[dict], fmt: str, end_card: bool = True) -> list[dict]:
    """Every scene gets a speaker and a mood. Tips reels are hosted by Ara; story reels may use Raju and Meera, and Ara always closes."""
    out = []
    n = len(scenes)
    for i, sc in enumerate(scenes):
        who = sc.get("who") if sc.get("who") in WHO else "ara"
        emo = sc.get("emotion") if sc.get("emotion") in EMOTIONS else ("happy" if i == n - 1 else "neutral")
        if fmt == "tips":
            who = "ara"
        if i == n - 1 and end_card:
            who, emo = "ara", "happy"
        out.append({**sc, "who": who, "emotion": emo, "voice": spoken(sc.get("voice", "")), "last": i == n - 1 and end_card,
                    "bubble": str(sc.get("bubble") or "")[:90] if fmt != "tips" and not (i == n - 1 and end_card) else ""})
    return out


def _silent_voice(items: list[dict], work: Path) -> None:
    for i, it in enumerate(items):
        wav = work / f"scene_{i:02d}.wav"
        _run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "3", str(wav)])
        it["audio_path"], it["duration_seconds"] = str(wav), 3.0
        it["words"] = voice_generator.spread_words(it["narration"], 2.6)


TONE_FOR_EMOTION = {"neutral": "warm", "happy": "playful", "worried": "serious", "surprised": "excited", "thinking": "curious"}


def _edge(items: list[dict], work: Path, p: voicelayer.Profile, story: bool) -> str:
    voice_generator.generate_all_scene_audio(scenes=items, voice=p.edge_voice, work_dir=work, rate=p.edge_rate, pitch=p.edge_pitch)
    for i, it in enumerate(items):
        final = work / f"scene_{i:02d}.wav"
        try:
            d, words = tts._natural(Path(it["audio_path"]), final, it, speed=1.0, pause_cap=p.pause_cap, edge_words=it.get("words"))
            it.update(audio_path=str(final), duration_seconds=d, words=words)
        except Exception as e:  # noqa: BLE001
            print(f"      natural pace skipped for scene {i + 1} ({type(e).__name__})")
    tts.even_pace(items, work, p.wps(story), hi=p.even_max)
    tts.level_volume(items, work)
    return "edge"


class VoiceUnavailable(RuntimeError):
    """The good voice could not be made and the robotic backup voice is not wanted for this reel."""


def make_voice(items: list[dict], work: Path, fmt: str = "tips", backup: bool = True) -> str:
    """Fills every item with audio_path, duration_seconds and words. Returns the engine used. Text, delivery, pitch and checks: brandmedia/voicelayer.py.
    1) ONE Gemini take of the whole script, cut into scenes; 2) cut not trusted: one Gemini call per scene; 3) Gemini down or sound broken: edge-tts for the whole video."""
    voicelayer.prepare_script(items)
    if os.environ.get("BRAND_TEST_SILENT") == "1":
        _silent_voice(items, work)
        return "silent"
    p = voicelayer.Profile.load(voiceprefs.reel_settings(_settings()))
    story = fmt == "story"
    key = os.environ.get("GEMINI_API_KEY", "")
    print(f"      Voice profile: {p.describe()}")
    for it in items:  # never spoken
        it.setdefault("delivery", {"tone": TONE_FOR_EMOTION.get(it.get("emotion"), "warm"), "pace": "normal", "pause_after": "short"})
    engine = ""
    if key:
        verifier = voicelayer.make_verifier(p, key)
        common: dict[str, Any] = {"speed": p.speed, "pause_cap": p.pause_cap, "target_wps": p.wps(story), "even_hi": p.even_max,
                                  "direction": voicelayer.direction(story), "check": verifier.check if verifier else None, "notes": p.notes}
        try:
            try:
                engine = take.narrate_take(items, work, key, voice_name=p.gemini_voice, story=story, **common)
            except take.SplitFailed as e:
                print(f"      one-take cut not trusted ({e}); one call per scene instead")
                engine = tts.narrate(scenes=items, voice=p.edge_voice, work_dir=work, rate=p.edge_rate, api_key=key, edge_pitch=p.edge_pitch,
                                     gemini_voice=p.gemini_voice, **common)
        except Exception as e:  # noqa: BLE001  voice service problem: the WHOLE video uses the edge voice
            print(f"      Gemini voice failed ({type(e).__name__}: {str(e)[:120]}); edge-tts for the whole video")
        if engine and engine != "edge":
            voicelayer.apply_pitch(items, work, p.pitch)
        if engine and (bad := voicelayer.audit(items)):
            print(f"      Voice audit failed ({'; '.join(bad)}); edge-tts for the whole video")
            engine = ""
    if not engine and key and not backup:
        raise VoiceUnavailable("Gemini voice not available right now; the reel is made later instead of with the backup voice")
    engine = engine or _edge(items, work, p, story)
    if bad := voicelayer.audit(items):
        raise RuntimeError("reel voice is broken: " + "; ".join(bad))
    return engine


def timeline(items: list[dict]) -> float:
    """Scene start times and lengths. A scene lasts exactly as long as its line plus a tiny gap: nothing is padded to feel slow."""
    t = 0.0
    for it in items:
        d = float(it["duration_seconds"])
        it["start"] = round(t, 3)
        it["dur"] = round(max(MIN_SCENE, d + GAP + (END_HOLD if it["last"] else 0)), 3)
        t += it["dur"]
    return round(t, 3)


def voice_track(items: list[dict], total: float, out: Path) -> Path:
    """All lines in one 48 kHz stereo file, each placed at its scene start."""
    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    for it in items:
        cmd += ["-i", it["audio_path"]]
    parts = [f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={int(it['start'] * 1000)}|{int(it['start'] * 1000)}[a{i}]" for i, it in enumerate(items)]
    mix = "".join(f"[a{i}]" for i in range(len(items))) + f"amix=inputs={len(items)}:duration=longest:normalize=0,apad=whole_dur={total:.3f},atrim=0:{total:.3f}[a]"
    _run(cmd + ["-filter_complex", ";".join(parts + [mix]), "-map", "[a]", "-ar", "48000", "-ac", "2", str(out)])
    return out


def encode_frames(items: list[dict], total: float, voice: Path, out: Path, tag: str, fmt: str, cover: str = "") -> None:
    from playwright.sync_api import sync_playwright

    frames = max(1, math.ceil(total * FPS))
    title = " ".join(str(cover or items[0].get("screen") or "").split())[:40]
    face = next((it["who"] for it in items if it["who"] != "ara"), "ara")  # a story shows its own character on the cover
    data = {"fmt": fmt, "tag": tag[:26], "logo": render.logo_html(), "cover": {"title": title, "who": face, "emotion": COVER_EMOTION},
            "scenes": [{k: it.get(k) for k in ("start", "dur", "screen", "sub", "who", "emotion", "bubble", "words", "last")} | {"bg": backdrop.data_uri(it.get("image_path"))} for it in items]}
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-", "-i", str(voice), "-map", "0:v", "-map", "1:a",
           "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-maxrate", "4000k", "-bufsize", "8000k",
           "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p", "-r", str(FPS), "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-t", f"{total:.3f}", "-movflags", "+faststart", str(out)]
    out.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            try:
                page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
                page.goto(TEMPLATE.resolve().as_uri())
                page.evaluate("d => setReel(d)", data)
                page.evaluate("document.fonts.ready.then(() => true)")
                page.wait_for_timeout(200)
                for i in range(frames):
                    page.evaluate(f"renderFrame({i / FPS:.4f})")
                    proc.stdin.write(page.screenshot(type="jpeg", quality=93))  # type: ignore[union-attr]
            finally:
                browser.close()
        proc.stdin.close()  # type: ignore[union-attr]
        err = proc.stderr.read().decode(errors="replace")  # type: ignore[union-attr]
        if proc.wait() != 0:
            raise RuntimeError(f"ffmpeg failed: {err[-600:]}")
    except BrokenPipeError:
        raise RuntimeError(f"ffmpeg stopped early: {proc.stderr.read().decode(errors='replace')[-600:]}") from None  # type: ignore[union-attr]
    finally:
        if proc.poll() is None:
            proc.kill()


def probe(path: Path) -> dict[str, Any]:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def verify_mp4(path: Path, expect_seconds: float | None = None) -> dict[str, Any]:
    """Raises when the file is not a proper MP4 that Instagram and every phone can play: H.264 + AAC, yuv420p, 1080x1920, decodes without errors, picture is not blank."""
    info = probe(path)
    streams = {s["codec_type"]: s for s in info["streams"]}
    v, a = streams.get("video"), streams.get("audio")
    if not v or not a:
        raise RuntimeError("mp4 check: video or audio stream is missing")
    if v["codec_name"] != "h264" or v.get("pix_fmt") != "yuv420p" or a["codec_name"] != "aac":
        raise RuntimeError(f"mp4 check: wrong codec ({v['codec_name']}/{v.get('pix_fmt')}/{a['codec_name']}), need h264/yuv420p/aac")
    if (int(v["width"]), int(v["height"])) != (W, H):
        raise RuntimeError(f"mp4 check: size {v['width']}x{v['height']}, need {W}x{H}")
    dur = float(info["format"]["duration"])
    if expect_seconds is not None and abs(dur - expect_seconds) > 0.8:
        raise RuntimeError(f"mp4 check: length {dur:.1f}s but {expect_seconds:.1f}s was planned")
    if dur < 3 or dur > 90:
        raise RuntimeError(f"mp4 check: length {dur:.1f}s is outside Instagram's 3 to 90 seconds")
    d = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "null", "-"], capture_output=True, text=True)
    if d.returncode != 0 or d.stderr.strip():
        raise RuntimeError(f"mp4 check: decode errors: {d.stderr.strip()[:300]}")
    shot = path.with_suffix(".check.jpg")
    _run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{dur * 0.4:.2f}", "-i", str(path), "-frames:v", "1", "-q:v", "4", str(shot)])
    size = shot.stat().st_size if shot.is_file() else 0
    shot.unlink(missing_ok=True)
    if size < 25_000:
        raise RuntimeError("mp4 check: the picture looks blank")
    return {"seconds": dur, "bytes": path.stat().st_size, "video": v["codec_name"], "audio": a["codec_name"]}


def make_reel(scenes: list[dict], out: Path, work: Path, seed: int = 0, fmt: str = "tips", tag: str = "", backup_voice: bool = True, end_card: bool = True, cover: str = "") -> Path:
    """scenes: [{screen, sub, voice, who?, emotion?, bubble?}]. BRAND_TEST_SILENT=1 (tests only) skips the network voice and uses 3 second silent scenes."""
    work.mkdir(parents=True, exist_ok=True)
    items = prepare(scenes, fmt, end_card)
    for it in items:
        it["narration"] = it["voice"]
    engine = make_voice(items, work, fmt, backup_voice)
    for it in items:
        it["words"] = it.get("words") or voice_generator.spread_words(it["narration"], float(it["duration_seconds"]))
    total = timeline(items)
    if os.environ.get("BRAND_TEST_SILENT") != "1":
        backdrop.add(items, work, os.environ.get("GEMINI_API_KEY", ""))
    voice = voice_track(items, total, work / "voice.wav")
    raw = work / "raw.mp4"
    encode_frames(items, total, voice, raw, tag, fmt, cover)
    mixed = work / "mixed.mp4"
    music.add_music(raw, mixed, work, volume=float(os.environ.get("BRAND_MUSIC_VOLUME", "0.16")), seed=seed)
    final = mixed
    for crf in (24, 27, 30):  # the Worker can fetch at most 20 MB from Telegram
        if final.stat().st_size <= MAX_BYTES:
            break
        final = work / f"small{crf}.mp4"
        _run(["ffmpeg", "-y", "-i", str(mixed), "-c:v", "libx264", "-preset", "medium", "-crf", str(crf), "-pix_fmt", "yuv420p", "-profile:v", "high", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(final)])
    out.parent.mkdir(parents=True, exist_ok=True)
    _run(["ffmpeg", "-y", "-i", str(final), "-c", "copy", "-movflags", "+faststart", str(out)])
    info = verify_mp4(out, total)
    if out.stat().st_size > MAX_BYTES + 1_500_000:
        raise RuntimeError(f"reel too big for Telegram bot download: {out.stat().st_size} bytes")
    print(f"      reel ok: {info['seconds']:.1f}s, {info['bytes'] // 1024} KB, {info['video']}/{info['audio']}, voice: {engine}")
    return out
