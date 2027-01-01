"""Voice settings Boss saved on the dashboard (KIRA: /ingest/voice). Nothing saved or KIRA not reachable = {} = the settings file is used as before."""
from __future__ import annotations

import json
import os
import urllib.request
from pathlib import Path
from typing import Any

from . import kira_sync, tts

FEMALE = {"Kore", "Sulafat", "Aoede"}  # their edge-tts stand-in is the female Hindi voice


def fetch(kind: str) -> dict[str, Any]:
    base, key = kira_sync._base(), os.environ.get("INGEST_KEY", "")
    if not base or not key:
        return {}
    try:
        req = urllib.request.Request(f"{base}/ingest/voice?for={kind}", headers={"x-ingest-key": key, "user-agent": kira_sync.UA})
        data = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8"))
        return data["prefs"] if isinstance(data.get("prefs"), dict) else {}
    except Exception as e:  # noqa: BLE001
        print(f"      Voice settings not read from KIRA ({type(e).__name__}); using the settings file")
        return {}


def reel_settings(settings: dict[str, Any]) -> dict[str, Any]:
    """The reel settings with the dashboard values on top."""
    p, s = fetch("reel"), dict(settings)
    if "voice" in p:
        s["reel_voice"] = p["voice"]
        s["voice"] = {**(s.get("voice") or {}), "hi": "hi-IN-SwaraNeural" if p["voice"] in FEMALE else "hi-IN-MadhurNeural"}
    if "speed" in p:  # the per-line evening target moves with the speed, or it would cancel the slider
        k = float(p["speed"]) / 1.0
        s["reel_voice_speed"] = p["speed"]
        s["reel_target_wps"] = float(s.get("reel_target_wps", 2.6)) * k
        s["reel_story_target_wps"] = float(s.get("reel_story_target_wps", 2.45)) * k
    if "pitch" in p:
        s["reel_voice_pitch"] = p["pitch"]
        s["reel_edge_pitch"] = f"{round(float(p['pitch']) * 4):+d}Hz"
    if "pause" in p:
        s["reel_pause_cap"] = p["pause"]
    return s


def short_settings(settings: dict[str, Any]) -> dict[str, Any]:
    """The Short settings with the dashboard values on top (kept under s["dashboard_voice"] for `narrate`)."""
    p, s = fetch("short"), dict(settings)
    for key, name, target, base, default in (("speed", "voice_speed", "voice_target_wps", 1.10, 2.7), ("story_speed", "story_voice_speed", "story_target_wps", 1.06, 2.35)):
        if key in p:
            s[name] = p[key]
            s[target] = float(s.get(target) or default) * float(p[key]) / base
    if "pause" in p:
        s["voice_pause_cap"] = p["pause"]
    if "story_voice" in p:
        s["story_voice"] = p["story_voice"]
    s["dashboard_voice"] = p
    return s


def narrate(settings: dict[str, Any], **kw: Any) -> str:
    """tts.narrate for a Short, with the chosen voice and pitch. With nothing saved it is exactly tts.narrate."""
    p, story = settings.get("dashboard_voice") or {}, bool(kw.get("story"))
    name = p.get("story_voice" if story else "voice")
    pitch = float(p.get("pitch") or 0)
    if name:
        kw["gemini_voice"] = name
        kw["voice"] = "hi-IN-SwaraNeural" if name in FEMALE else "hi-IN-MadhurNeural"
    if pitch:
        kw["edge_pitch"] = f"{round(pitch * 4):+d}Hz"
    if not settings.get("voice_notes", False):  # no delivery notes are sent, so none can be spoken
        kw.setdefault("notes", False)
    engine = tts.narrate(**kw)
    if pitch and engine != "edge":
        from brandmedia import voicelayer
        voicelayer.apply_pitch(kw["scenes"], Path(kw["work_dir"]), pitch)
    return engine


HOOK_RULE = "Scene 1 voiceover is at most 9 words and states the most surprising thing first."
CTA_RULE = "The last scene asks one very easy A-or-B question to answer in the comments."


def tune() -> dict[str, Any]:
    """Changes made by KIRA's reach analysis (GET /ingest/tune). {} when KIRA is not reachable."""
    base, key = kira_sync._base(), os.environ.get("INGEST_KEY", "")
    if not base or not key:
        return {}
    try:
        req = urllib.request.Request(f"{base}/ingest/tune", headers={"x-ingest-key": key, "user-agent": kira_sync.UA})
        data = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8"))
        return data["tune"] if isinstance(data.get("tune"), dict) else {}
    except Exception as e:  # noqa: BLE001
        print(f"      Reach tuning not read from KIRA ({type(e).__name__})")
        return {}


def apply_tune(settings: dict[str, Any], niche_config: dict[str, Any], t: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    s, n = dict(settings), dict(niche_config)
    sec = t.get("seconds")
    if isinstance(sec, (int, float)) and 25 <= sec <= 45:
        s["video_length_seconds_target"] = int(sec)
        # story Shorts have their own length: take off as many seconds as the analysis took off its 35 s default
        s["story_target_seconds"] = max(40, float(s.get("story_target_seconds", 54)) - max(0, 35 - int(sec)))
    extra = [rule for k, rule in (("hook", HOOK_RULE), ("cta", CTA_RULE)) if t.get(k) is True]
    if extra:
        n["rules"] = " ".join([str(n.get("rules", "")), *extra]).strip()
        n["tune_rules"] = " ".join(extra)  # the story writer reads this one
    return s, n
