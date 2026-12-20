"""The voiceover layer of a Short: ONLY the words the voice speaks, kept apart from everything else.

A scene carries four separate layers, and they must never leak into each other:

  voiceover   scene["narration"]   the spoken words (Devanagari Hindi). Nothing else. This is what the voice reads and what the captions show.
  delivery    scene["delivery"]    HOW it is said (tone, pace, pause, stressed words). Goes to the voice director's notes, is never spoken.
  on-screen   scene["visual"], ["beats"]   short keywords and cards. Never read aloud, never copied into the voiceover.
  picture     scene["cast"], ["action"], ["scene_brief"], ["image_prompt"] ...   who is on screen, the place, the light. Never spoken.

`strip_directions` repairs a voiceover that picked up stage directions or labels, `leaks` reports what is still wrong, `clean_delivery`
validates the delivery notes, and `export` writes the three layers as SEPARATE files (voiceover.txt is the pure read-through script).
Everything here is offline and pure, except `export`, which only writes files.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

TONES = ("neutral", "excited", "curious", "dramatic", "warm", "reverent", "serious", "playful", "hushed", "urgent", "sad")
PACES = ("slow", "normal", "fast")
PAUSES = ("none", "short", "long")

TONE_FOR_MOOD = {"divine": "reverent", "battle": "urgent", "sorrow": "sad", "mystery": "hushed", "joy": "playful", "suspense": "hushed", "calm": "warm"}
# "slow" is only for real sorrow: a voice that is slow in every scene sounds sleepy (engine/pace.py also squeezes the pauses after the voice is made)
PACE_FOR_TONE = {"excited": "fast", "urgent": "fast", "playful": "fast", "sad": "slow"}
TONE_WORDS = {
    "neutral": "even and clear", "excited": "bright, energetic and amazed", "curious": "intrigued, leaning in, a question in the voice",
    "dramatic": "dramatic, a quick breath before the key word", "warm": "warm and friendly, like talking to a close friend",
    "reverent": "soft, respectful and full of wonder", "serious": "grave and steady", "playful": "light, smiling, a little cheeky",
    "hushed": "low and hushed, as if sharing a secret", "urgent": "fast, tense, rising", "sad": "soft and heavy with feeling",
}
PAUSE_WORDS = {"none": "run straight into the next line", "short": "only a tiny breath after the line", "long": "a brief beat after the line to let it land"}
PACE_WORDS = {"slow": "a gentle but flowing pace", "normal": "a lively, natural pace", "fast": "a fast, energetic pace"}

# --- what must never be spoken ---------------------------------------------------------------------------------------------------------
_BRACKETS = re.compile(r"\[[^\]]{0,80}\]|\*[^*\n]{0,80}\*|\{[^}]{0,80}\}|\((?=[^)]*[A-Za-z])[^)\u0900-\u097f]{0,80}\)")
_LABEL = re.compile(
    r"^\s*(?:narrator|narration|voice[- ]?over|vo|voice|speaker|scene\s*\d+|hook|cta|outro|intro|title|on[- ]?screen(?:\s+text)?|screen(?:\s+text)?|"
    r"visual|image|picture|camera|cut\s+to|sfx|music|character|delivery|tone)\s*[:\-\u2013\u2014]\s*", re.I | re.M)
_URL = re.compile(r"https?://\S+|www\.\S+")
_JUNK = re.compile(r"[#@_`~^|<>{}\\]|[\U0001F000-\U0001FAFF\u2600-\u27BF]")
_SCREEN_REF = re.compile(r"on[- ]?screen|text appears|screen par likha|स्क्रीन पर (?:लिखा|दिख)|camera|cut to|\bscene\s*\d|\bimage\b|\bvisual\b|\bbeat\b|\bcaption\b", re.I)
DEVANAGARI = re.compile("[\u0900-\u097f]")
LATIN_WORD = re.compile(r"[A-Za-z]{2,}")
DIGITS = re.compile(r"\d")


def strip_directions(text: str) -> str:
    """Spoken words only: drops [pause] / *excited* / (sigh) stage directions, 'Narrator:' / 'On screen:' labels, links, emojis, hashtags, markdown.
    Does NOT touch repeated words (that is the voice step's job), so it is safe for tests and for short lines."""
    t = _BRACKETS.sub(" ", str(text or ""))
    t = _URL.sub(" ", t)
    t = _LABEL.sub("", t)
    t = _JUNK.sub(" ", t)
    return " ".join(t.split())


def leaks(text: str) -> list[str]:
    """Codes for what in a voiceover line does not belong in it (checked on the RAW text): direction, label, link, markup, screen_ref, latin."""
    raw = str(text or "")
    found = []
    if _BRACKETS.search(raw):
        found.append("direction")
    if _LABEL.search(raw):
        found.append("label")
    if _URL.search(raw):
        found.append("link")
    if _JUNK.search(raw):
        found.append("markup")
    if _SCREEN_REF.search(raw):
        found.append("screen_ref")
    spoken = _LABEL.sub("", _BRACKETS.sub(" ", raw))  # judge the language of the words themselves, not of the direction that leaked in
    words = spoken.split()
    if words and DEVANAGARI.search(spoken) and len(LATIN_WORD.findall(spoken)) / len(words) > 0.25:
        found.append("latin")
    return found


# --- delivery ------------------------------------------------------------------------------------------------------------------------------
def _norm(w: str) -> str:
    return str(w).strip(" .,!?;:\"'()-\u0964\u2026\u2018\u2019\u201c\u201d").lower()


def infer_tone(narration: str, mood: str | None = None) -> str:
    if mood in TONE_FOR_MOOD:
        return TONE_FOR_MOOD[mood]
    t = str(narration or "").strip()
    if t.endswith("?") or "?" in t[-3:]:
        return "curious"
    if t.endswith("!"):
        return "excited"
    return "neutral"


def clean_delivery(raw: Any, narration: str = "", mood: str | None = None) -> dict[str, Any]:
    """The writer's delivery notes (untrusted) -> {tone, pace, pause_after, emphasis, inferred}. Missing or unknown values are inferred, never trusted blindly.
    `emphasis` keeps only words that are really in the narration, so a note can never smuggle new words into the voice."""
    raw = raw if isinstance(raw, dict) else {}

    def pick(key: str, allowed: tuple[str, ...]) -> str:
        v = str(raw.get(key, "")).strip().lower().replace(" ", "_")
        return v if v in allowed else ""

    given = pick("tone", TONES)
    tone = given or infer_tone(narration, mood)
    pace = pick("pace", PACES) or PACE_FOR_TONE.get(tone, "normal")
    pause = pick("pause_after", PAUSES) or "short"
    spoken = {_norm(w) for w in str(narration).split()}
    emph: list[str] = []
    for w in raw.get("emphasis") if isinstance(raw.get("emphasis"), list) else []:
        w = " ".join(str(w).split())[:24]
        if w and _norm(w) in spoken and w not in emph:
            emph.append(w)
    return {"tone": tone, "pace": pace, "pause_after": pause, "emphasis": emph[:3], "inferred": not given}


def delivery_note(scene: dict[str, Any]) -> str:
    """One director's-note sentence for the voice engine. It goes into the 'do not speak' block of the TTS prompt, never into the transcript."""
    d = clean_delivery(scene.get("delivery"), str(scene.get("narration", "")), scene.get("mood"))
    note = f"For this line: {TONE_WORDS[d['tone']]}; {PACE_WORDS[d['pace']]}; {PAUSE_WORDS[d['pause_after']]}."
    if d["emphasis"]:
        note += " Lean on these words: " + ", ".join(d["emphasis"]) + "."
    return note


# --- the separate script files -------------------------------------------------------------------------------------------------------------
def lines(scenes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for i, s in enumerate(scenes):
        text = strip_directions(s.get("narration", ""))
        item: dict[str, Any] = {"n": i + 1, "text": text, "words": len(text.split()), "delivery": clean_delivery(s.get("delivery"), text, s.get("mood"))}
        if s.get("duration_seconds"):
            item["seconds"] = round(float(s["duration_seconds"]), 2)
        out.append(item)
    return out


def to_text(scenes: list[dict[str, Any]]) -> str:
    """The pure read-through script: one scene per paragraph, spoken words only. No numbers, labels, notes or on-screen text."""
    return "\n\n".join(l["text"] for l in lines(scenes) if l["text"]) + "\n"


def onscreen(scenes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"n": i + 1, "type": s.get("type", ""), "visual": s.get("visual") or {}, "beats": s.get("beats") or []} for i, s in enumerate(scenes)]


def shotlist(scenes: list[dict[str, Any]], bible: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Per scene: who is on screen, what they do, the place and the picture prompt. Nothing that is spoken."""
    names = {c["id"]: c.get("name", c["id"]) for c in (bible or {}).get("characters", [])}
    out = []
    for i, s in enumerate(scenes):
        item: dict[str, Any] = {"n": i + 1}
        for key in ("cast", "action", "scene_brief", "location", "shot", "camera", "mood", "image_query", "art", "image_prompt"):
            if s.get(key):
                item[key] = s[key]
        if s.get("characters"):
            item["characters"] = [names.get(c, c) for c in s["characters"]]
        out.append(item)
    return out


def shotlist_md(scenes: list[dict[str, Any]], bible: dict[str, Any] | None = None) -> str:
    rows = ["# Shot list (picture side only; the spoken words are in voiceover.txt)", ""]
    for item in shotlist(scenes, bible):
        rows.append(f"## Scene {item.pop('n')}")
        for k, v in item.items():
            rows.append(f"- **{k}**: " + (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v)))
        rows.append("")
    return "\n".join(rows)


def export(script: dict[str, Any], out_dir: Path, bible: dict[str, Any] | None = None) -> dict[str, str]:
    """Writes the layers as separate files and returns {name: path}:
    voiceover.txt (spoken words only), voiceover.json (line + delivery + timing), onscreen.json, shotlist.json, shotlist.md, characters.json (story bible)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    scenes = script.get("scenes") or []
    files = {
        "voiceover.txt": to_text(scenes),
        "voiceover.json": json.dumps({"title": script.get("title", ""), "lines": lines(scenes)}, ensure_ascii=False, indent=2),
        "onscreen.json": json.dumps(onscreen(scenes), ensure_ascii=False, indent=2),
        "shotlist.json": json.dumps(shotlist(scenes, bible), ensure_ascii=False, indent=2),
        "shotlist.md": shotlist_md(scenes, bible),
    }
    if not bible:  # a normal Short: the cast of this script in detail (who, look, arc, scenes)
        try:
            from . import cast as _cast
            sheet = _cast.cast_sheet(scenes)
            if sheet:
                files["cast_sheet.json"] = json.dumps({"characters": sheet}, ensure_ascii=False, indent=2)
        except Exception:  # noqa: BLE001 - the extra file must never stop a Short
            pass
    if bible:
        files["characters.json"] = json.dumps({"characters": bible.get("characters", []), "locations": bible.get("locations", []), "art_style": bible.get("art_style", "")}, ensure_ascii=False, indent=2)
    paths = {}
    for name, body in files.items():
        p = out_dir / name
        p.write_text(body, encoding="utf-8")
        paths[name] = str(p)
    return paths
