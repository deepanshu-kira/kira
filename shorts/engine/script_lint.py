"""Offline script checks: what makes a Short drop viewers or sound wrong when read by the voice, found WITHOUT a model call.

`lint(script)` -> issues [{level: "warn"|"info", scene: index or None, code, msg}]. The messages are written as concrete fixes, so they go
straight into the editor/rewriter prompts. `autofix(script)` repairs the few things that are safe to repair by code. Pure functions, no network.
"""
from __future__ import annotations

import re
from typing import Any

from . import voiceover

DEVANAGARI = voiceover.DEVANAGARI
LATIN_WORD = voiceover.LATIN_WORD
DIGITS = voiceover.DIGITS
SENTENCE_END = re.compile(r"(?<=[.!?\u0964\u2026])\s+")
FILLER_OPENERS = (
    "नमस्ते", "नमस्कार", "हेलो", "हैलो", "दोस्तों आज", "दोस्तो आज", "आज हम", "आज की वीडियो", "आज के वीडियो", "स्वागत",
    "welcome", "hello", "hi guys", "hey guys", "today we", "in this video", "in today",
)
CTA_WORDS = ("कमेंट", "कमेन्ट", "फॉलो", "फोलो", "सब्सक्राइब", "बताओ", "बताइए", "बताइये", "शेयर", "लाइक", "follow", "comment", "subscribe", "share", "?")
HOOK_MAX_WORDS = 14
SENTENCE_MAX_WORDS = 16
SCENE_MIN_WORDS, SCENE_MAX_WORDS = 5, 26
CARD_TEXT_MAX_WORDS = 6  # a title / keyword card is not a subtitle


def _words(text: str) -> list[str]:
    return str(text or "").split()


def _issue(level: str, scene: int | None, code: str, msg: str) -> dict[str, Any]:
    return {"level": level, "scene": scene, "code": code, "msg": msg}


def _norm(w: str) -> str:
    return str(w).strip(" .,!?;:\"'()-\u0964\u2026").lower()


def _cue_in(cue: Any, words: list[str]) -> bool:
    c = _norm((str(cue).split() or [""])[0])
    return not c or any(_norm(w) == c for w in words)


def lint(script: dict[str, Any]) -> list[dict[str, Any]]:
    scenes = script.get("scenes") or []
    out: list[dict[str, Any]] = []
    if not scenes:
        return [_issue("warn", None, "no_scenes", "the script has no scenes")]

    title = str(script.get("title", ""))
    if DEVANAGARI.search(title):
        out.append(_issue("warn", None, "title_script", "the title must be in Hinglish/English (Latin letters), not Devanagari"))
    if len(title) > 70:
        out.append(_issue("info", None, "title_long", f"title is {len(title)} characters; keep it at 70 or less so it is not cut off"))

    first = str(scenes[0].get("narration", ""))
    n_first = len(_words(first))
    if n_first > HOOK_MAX_WORDS:
        out.append(_issue("warn", 0, "hook_long", f"the hook is {n_first} words; cut it to {HOOK_MAX_WORDS} or fewer, one punchy sentence"))
    if first.strip().lower().startswith(FILLER_OPENERS):
        out.append(_issue("warn", 0, "hook_filler", "the hook starts with a greeting/intro; open inside the surprise, claim or question instead"))
    if n_first and "?" not in first and "!" not in first:
        out.append(_issue("info", 0, "hook_flat", "the hook has no question or exclamation; a curiosity gap or bold claim holds viewers better"))

    starts: dict[str, int] = {}
    for i, s in enumerate(scenes):
        text = str(s.get("narration", ""))
        words = _words(text)
        n = i + 1
        if len(words) > SCENE_MAX_WORDS:
            out.append(_issue("warn", i, "scene_long", f"scene {n} is {len(words)} words; split it or cut to {SCENE_MAX_WORDS} or fewer"))
        elif len(words) < SCENE_MIN_WORDS and i not in (0, len(scenes) - 1):
            out.append(_issue("info", i, "scene_short", f"scene {n} is only {len(words)} words; merge it into a neighbour or give it a real fact"))
        for sent in SENTENCE_END.split(text):
            if len(_words(sent)) > SENTENCE_MAX_WORDS:
                out.append(_issue("warn", i, "sentence_long", f"scene {n} has a {len(_words(sent))}-word sentence; speakable sentences are {SENTENCE_MAX_WORDS} words or fewer"))
                break
        if DIGITS.search(text):
            out.append(_issue("warn", i, "digits", f"scene {n} has digits in the voiceover; write numbers as spoken words so the voice reads them naturally"))
        leak = [c for c in voiceover.leaks(text) if c != "latin"]
        if leak:
            out.append(_issue("warn", i, "voiceover_leak", f"scene {n} voiceover contains non-spoken material ({', '.join(leak)}); the voiceover is ONLY the words to be spoken, "
                                                            "keep directions, on-screen text and picture notes in their own fields"))
        latin = len(LATIN_WORD.findall(text))
        if words and latin / len(words) > 0.25 and any(DEVANAGARI.search(str(x.get("narration", ""))) for x in scenes):
            out.append(_issue("warn", i, "latin_narration", f"scene {n} voiceover is mostly Latin letters; write spoken Hindi in Devanagari (common English words go in Devanagari too: थ्योरी)"))
        # the on-screen card must not be a copy of the voiceover
        vis_text = " ".join(str(v) for v in (s.get("visual") or {}).values())
        if s.get("type") == "text_point" and len(_words(vis_text)) > CARD_TEXT_MAX_WORDS:
            out.append(_issue("warn", i, "card_is_subtitle", f"scene {n} on-screen text is {len(_words(vis_text))} words; keep it to a 1-4 word keyword, the voiceover already says the rest"))
        key = " ".join(words[:2]).lower()
        if key:
            starts[key] = starts.get(key, 0) + 1
        for b in s.get("beats") or []:
            if isinstance(b, dict) and not _cue_in(b.get("cue", ""), words):
                out.append(_issue("info", i, "cue_missing", f"scene {n}: beat cue {str(b.get('cue', ''))!r} is not a word of its voiceover; it will be snapped to the nearest spoken word"))
    for key, n in starts.items():
        if n >= 3 and len(scenes) >= 4:
            out.append(_issue("warn", None, "repeated_opening", f"{n} scenes start with the same words ({key!r}); vary the openings"))

    last = str(scenes[-1].get("narration", "")).lower()
    if not any(w in last for w in CTA_WORDS):
        out.append(_issue("warn", len(scenes) - 1, "no_cta", "the last scene has no call to action; end with one specific ask (a question to answer in the comments, or follow)"))

    # characters and scene building
    chars = [((s.get("cast") or {}).get("character")) for s in scenes]
    given = [c for c in chars if c]
    if len(given) >= 3 and len(set(given)) < 2:
        out.append(_issue("info", None, "one_character", "only one character is used; let a second one (Spark, Shade or Pixel) carry the middle scenes"))
    if len(scenes) >= 4 and not any(s.get("action") for s in scenes):
        out.append(_issue("info", None, "no_character_action", "no scene says what its character DOES; give every scene a short action (e.g. 'leans in and taps a clue board')"))
    if len(scenes) >= 4 and not any(s.get("scene_brief") or s.get("art") for s in scenes):
        out.append(_issue("info", None, "no_scene_brief", "no scene has a picture brief; give each scene a setting, time, light and focus so the background matches the words"))
    tones = [(s.get("delivery") or {}).get("tone") for s in scenes if s.get("delivery")]
    if len(tones) >= 4 and len(set(tones)) == 1:
        out.append(_issue("info", None, "flat_delivery", "every line has the same delivery tone; vary it (curious in the set-up, dramatic at the turn, warm at the end)"))
    return out


def autofix(script: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Safe repairs only: a writer-chosen cast that breaks the show rules (Vee opens and closes), duplicate beat words inside a scene.
    Beat timing itself is fixed later against the REAL spoken words (engine.beats.time_beats). Returns (script, what was changed)."""
    done: list[str] = []
    scenes = script.get("scenes") or []
    if len(scenes) >= 2:
        for idx, label in ((0, "opening"), (len(scenes) - 1, "closing")):
            c = scenes[idx].get("cast")
            if isinstance(c, dict) and c.get("character") not in (None, "vee"):
                c["character"] = "vee"
                done.append(f"{label} scene hosted by Vee")
    for i, s in enumerate(scenes):
        seen: set[str] = set()
        kept = []
        for b in s.get("beats") or []:
            key = _norm(b.get("text", "")) if isinstance(b, dict) else ""
            if key and key in seen:
                continue
            seen.add(key)
            kept.append(b)
        if len(kept) != len(s.get("beats") or []):
            s["beats"] = kept
            done.append(f"scene {i + 1}: duplicate beat removed")
    return script, done


def score(issues: list[dict[str, Any]]) -> float:
    """0-10: every warning costs 1, every info 0.3 (never below 0)."""
    return round(max(0.0, 10.0 - sum(1.0 if i["level"] == "warn" else 0.3 for i in issues)), 1)


def fixes_text(issues: list[dict[str, Any]], limit: int = 6) -> list[str]:
    """Warnings first, as short fix sentences for a rewrite prompt."""
    ordered = sorted(issues, key=lambda i: i["level"] != "warn")
    return [i["msg"] for i in ordered][:limit]


__all__ = ["lint", "autofix", "score", "fixes_text"]
