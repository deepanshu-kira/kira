"""Turns a topic into a structured, scene-by-scene script for the renderer."""

from __future__ import annotations

import re
from typing import Any

from . import llm

SCENE_FIELDS: dict[str, tuple[str, ...]] = {
    "title_card": ("title", "subtitle"),
    "text_point": ("text",),
    "code_snippet": ("code", "language"),
    "comparison": ("left_label", "left_text", "right_label", "right_text"),
    "stat_card": ("stat", "label"),
    "outro_card": ("title", "subtitle"),
}

SCENE_TYPES = """
- "title_card": big title text. visual: {"title": str, "subtitle": str}
- "text_point": one short statement/kinetic text on screen. visual: {"text": str}
- "code_snippet": a short code block (<=6 lines, <=40 chars per line). visual: {"code": str, "language": str}
- "comparison": two-column before/after or wrong/right. visual: {"left_label": str, "left_text": str, "right_label": str, "right_text": str}
- "stat_card": one big number/fact (stat <= 8 characters). visual: {"stat": str, "label": str}
- "outro_card": closing CTA. visual: {"title": str, "subtitle": str}
"""

LANGUAGE_RULE = (
    "LANGUAGE (mandatory): every narration is natural conversational Hindi (as young Indians speak) in Devanagari script. "
    "All on-screen text (visual fields, beats text), title, description and tags are Hinglish or English in Latin script, never Devanagari. "
    "Each scene also has \"beats\": 1-3 punchy on-screen words that are NOT subtitles, e.g. "
    "[{\"text\": \"SECRET!\", \"cue\": \"<exact word copied from that narration, where it should appear>\", \"icon\": \"bolt|star|question|fire|shield\"}]. "
    "Beat text is at most 3 words and matches what is being said at that moment."
)
DEVANAGARI = re.compile("[\u0900-\u097f]")
ICONS = ("bolt", "star", "question", "fire", "shield")


def clean_beats(raw: Any) -> list[dict[str, str]]:
    out = []
    for b in raw if isinstance(raw, list) else []:
        if not isinstance(b, dict):
            continue
        text = " ".join(str(b.get("text", "")).split())[:28]
        if text and not DEVANAGARI.search(text):
            icon = str(b.get("icon", ""))
            out.append({"text": text, "cue": str(b.get("cue", ""))[:40], "icon": icon if icon in ICONS else "star"})
    return out[:3]


PROMPT_TEMPLATE = """{language}

Write a {target_seconds}-second YouTube Short script.

Series today: {theme}
Topic: {topic}
Angle: {angle}
Audience: {audience}
Tone: {tone}
Suggested scene order: {scene_mix} (you may add 1-2 text_point scenes in the middle)
{brief_block}
Rules:
- The hook (first scene) must grab attention in under 3 seconds: a bold claim,
  a surprising fact, or a direct question. No throat-clearing intros.
- Write narration as natural spoken sentences, not bullet fragments. Narration is read by a
  text-to-speech voice: write code symbols as words ("dot Result", "async await"), no emojis.
- Build the middle as a short story/argument, not a list of unrelated facts.
- {rules}
- End with one concrete CTA sentence worked into the outro_card naturally.
- 4 to 7 scenes total. Each scene's narration takes roughly 4-9 seconds to speak (~2.5 words/second).
- The WHOLE narration must stay under {max_words} words, so the video is under 60 seconds.
- Any code must be correct and runnable as shown, at most 6 lines of at most 40 characters.
- Use these scene types only:
{scene_types}

Respond with ONLY a JSON object, no markdown fences, no commentary:
{{
  "title": "YouTube title, <=70 chars, curiosity-driven, no clickbait lies",
  "description": "2-3 sentence YouTube description",
  "tags": ["5 to 8 relevant tags"],
  "scenes": [
    {{"type": "title_card", "narration": "...", "visual": {{...fields for this type...}}, "beats": [{{"text": "...", "cue": "...", "icon": "bolt"}}]}}
  ]
}}
"""


def normalize_script(data: dict[str, Any]) -> dict[str, Any]:
    """Validates and cleans the model's JSON (it is untrusted data): fixed types, strings only, sane sizes."""
    for field in ("title", "description", "tags", "scenes"):
        if field not in data:
            raise ValueError(f"script missing `{field}`")
    scenes_in = data["scenes"]
    if not isinstance(scenes_in, list) or not scenes_in:
        raise ValueError("script has zero scenes")
    scenes: list[dict[str, Any]] = []
    for s in scenes_in[:7]:
        if not isinstance(s, dict):
            continue
        narration = " ".join(str(s.get("narration", "")).split())
        if not narration:
            continue
        stype = s.get("type") if s.get("type") in SCENE_FIELDS else "text_point"
        vis_in = s.get("visual") if isinstance(s.get("visual"), dict) else {}
        visual = {k: str(vis_in.get(k, ""))[:400] for k in SCENE_FIELDS[stype]}
        if stype == "code_snippet":  # the renderer shows 6 lines; never cut a line in the middle, drop whole extra lines instead
            visual["code"] = "\n".join(visual["code"].replace("\r", "").split("\n")[:6])
        if stype == "text_point" and not visual["text"]:
            visual["text"] = "" if DEVANAGARI.search(narration) else narration[:120]
        scenes.append({"type": stype, "narration": narration[:600], "visual": visual, "beats": clean_beats(s.get("beats"))})
    if len(scenes) < 3:
        raise ValueError(f"script has only {len(scenes)} usable scenes")
    tags = [str(t).strip().lstrip("#")[:30] for t in (data["tags"] if isinstance(data["tags"], list) else []) if str(t).strip()][:8]
    return {
        "title": " ".join(str(data["title"]).split())[:100] or "HeroVerse Short",
        "description": str(data["description"]).strip()[:4000],
        "tags": tags,
        "scenes": scenes,
    }


MAX_WORDS = 125  # about 54 seconds of speech


def brief_block(brief: dict[str, Any] | None) -> str:
    if not brief:
        return ""
    lines = ["Production brief (use it; it came from the channel owner's idea):"]
    if brief.get("key_points"):
        lines.append("- Points to teach, in order: " + " | ".join(brief["key_points"]))
    if brief.get("hooks"):
        lines.append("- Hook candidates (use the strongest, or write a better one): " + " | ".join(brief["hooks"]))
    lines.append(f"- Viewer level: {brief.get('level', 'intermediate')}")
    if brief.get("needs_code"):
        lines.append("- Include a short code_snippet that shows it.")
    return "\n".join(lines) + "\n"


def write_script(*, topic: str, angle: str, niche_config: dict[str, Any], target_seconds: int = 45, api_key: str | None = None,
                 plan_entry: dict[str, Any] | None = None, brief: dict[str, Any] | None = None) -> dict[str, Any]:
    plan_entry = plan_entry or {}
    prompt = PROMPT_TEMPLATE.format(
        language=LANGUAGE_RULE, topic=topic, angle=angle, audience=niche_config["audience"], tone=niche_config["tone"], target_seconds=target_seconds,
        theme=plan_entry.get("theme", "General"), scene_mix=", ".join(plan_entry.get("scene_mix", [])) or "your choice", scene_types=SCENE_TYPES,
        brief_block=brief_block(brief), max_words=MAX_WORDS, rules=niche_config.get("rules", "Only state things you are sure are correct. No invented statistics, no quotes from real people."),
    )
    last: Exception | None = None
    for _ in range(2):  # one fresh try if the first answer is unusable
        try:
            return normalize_script(llm.generate_json(prompt, api_key))
        except ValueError as e:
            last = e
    raise ValueError(f"Gemini script unusable twice: {last}")


REVIEW_TEMPLATE = """{language}

You are a strict editor for YouTube Shorts. Improve this draft script. Keep the topic and the JSON shape.

Topic: {topic}
Audience: {audience} (level: {level})
Draft (JSON):
{draft}

Check and fix:
1. HOOK: the first scene must make a viewer stay in 3 seconds. If it is generic, rewrite it.
2. ACCURACY: {rules} Remove or fix anything you are not sure of.
3. FLOW: the middle must build one argument; cut filler and repeats.
4. LENGTH: whole narration under {max_words} words (now {words}). Each scene 10-23 words.
5. SPEECH: narration is read by a text-to-speech voice: symbols as words, no emojis, no hashtags.
6. Code: at most 6 lines, at most 40 characters per line, runnable as shown.
7. The last scene is a clear one-sentence call to action.

Respond with ONLY the improved JSON object (same keys: title, description, tags, scenes), no commentary.
"""


def review_script(script: dict[str, Any], *, topic: str, niche_config: dict[str, Any], brief: dict[str, Any] | None = None, api_key: str | None = None) -> tuple[dict[str, Any], bool]:
    """One editor pass. Returns (script, improved). Any failure or a worse result keeps the original: the review can only help, never block."""
    import json

    from .pacing import estimate_seconds

    words = sum(len(s["narration"].split()) for s in script["scenes"])
    prompt = REVIEW_TEMPLATE.format(
        language=LANGUAGE_RULE, topic=topic, audience=niche_config["audience"], level=(brief or {}).get("level", "intermediate"),
        draft=json.dumps({k: script[k] for k in ("title", "description", "tags", "scenes")}, ensure_ascii=False), max_words=MAX_WORDS, words=words, rules=niche_config.get("rules", "Only state things you are sure are correct. No invented statistics, no quotes from real people."),
    )
    try:
        better = normalize_script(llm.generate_json(prompt, api_key, temperature=0.4))
    except Exception as e:  # noqa: BLE001
        print(f"    review pass skipped ({type(e).__name__})")
        return script, False
    if estimate_seconds(better["scenes"]) > 58 and estimate_seconds(better["scenes"]) >= estimate_seconds(script["scenes"]):
        return script, False  # the "improvement" is longer and too long: keep the draft
    return better, True


def finalize_metadata(script: dict[str, Any]) -> dict[str, Any]:
    """YouTube decides Short vs normal video by length and shape, and shows hashtags from the description: add #Shorts and up to 2 topic tags."""
    desc = script["description"].strip()
    tags = [f"#{''.join(ch for ch in t if ch.isalnum())}" for t in script["tags"][:2] if any(ch.isalnum() for ch in t)]
    extra = [h for h in ["#Shorts", *tags] if h.lower() not in desc.lower()]
    if extra:
        desc = f"{desc}\n\n{' '.join(extra)}"
    script["description"] = desc[:4000]
    return script
