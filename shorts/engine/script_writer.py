"""Turns a topic into a structured, scene-by-scene script for the renderer.

Every scene is written in FOUR separate layers so the spoken words never mix with anything else:
  voiceover  the words the voice speaks (becomes scene["narration"], read by the voice and shown as captions)
  delivery   how the voice says it (tone, pace, pause, stressed words); never spoken
  screen     on-screen keyword card and beats; never spoken
  stage      the character on screen: who, emotion, pose, backdrop and what they DO; never spoken
  picture    the background picture: a real-photo query and a scene brief (setting, time, light, mood, focus); never spoken
`normalize_script` accepts this layered shape and the older flat shape, and always returns the flat scene the renderer reads.
"""

from __future__ import annotations

import json
import re
from typing import Any

from . import cast, characters, llm, script_lint, voiceover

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
- "text_point": one short keyword on screen (1 to 4 words, never a sentence). visual: {"text": str}
- "code_snippet": a short code block (<=6 lines, <=40 chars per line). visual: {"code": str, "language": str}
- "comparison": two-column before/after or wrong/right. visual: {"left_label": str, "left_text": str, "right_label": str, "right_text": str}
- "stat_card": one big number/fact (stat <= 8 characters). visual: {"stat": str, "label": str}
- "outro_card": closing CTA. visual: {"title": str, "subtitle": str}
"""

LANGUAGE_RULE = (
    "LANGUAGE (mandatory): every voiceover is natural conversational Hindi (as young Indians speak) in Devanagari script. "
    "All on-screen text (screen.visual fields, beats text), the stage action, the picture brief, title, description and tags are Hinglish or English in Latin script, never Devanagari."
)
VOICEOVER_RULE = (
    "VOICEOVER = the words the voice speaks, and NOTHING else. It must make full sense with the sound alone, and the captions show it word for word. "
    "NEVER put into a voiceover: stage directions or brackets, labels such as 'Narrator:', on-screen text, hashtags, emojis, digits, a description of the picture "
    "('is scene mein...'), or the words screen, image, camera. Everything that is not spoken goes in its own layer: delivery (how to say it), screen (what is written on screen), "
    "stage (the character), picture (the background). Never copy the voiceover into screen.visual, and never copy a card into the voiceover."
)
DELIVERY_RULE = (
    "DELIVERY (per scene, never spoken): {\"tone\": " + "|".join(voiceover.TONES) + ", \"pace\": slow|normal|fast, \"pause_after\": none|short|long, "
    "\"emphasis\": [up to 3 words copied exactly from THAT voiceover]}. Direct the voice like an actor: curious in the set-up, dramatic at the turn, warm at the end; "
    "never the same tone in every scene."
)
def cast_rule(plan: dict[str, Any] | None = None) -> str:
    """The CHARACTERS rule of the writer prompt. Without a casting plan: the four mascots and every saved character. With one (engine/characters.py `make_cast`):
    only the characters chosen for THIS Short, each with the job the casting director gave them, so the writer writes every line in the right character's voice."""
    ids = list((plan or {}).get("ids") or [])
    plan_block = (characters.cast_block(ids, (plan or {}).get("jobs") or {}) + "\n") if ids else ""
    return (
        "CHARACTERS (stage layer; values in English/Latin). The cast is fixed, treat them as actors with a job:\n" + cast.profile_block(ids or None) + "\n" + plan_block +
        "Write each line in the voice of the character who says it (their personality and way of speaking above; a catchphrase may be used once, never forced). "
        "Pick the character whose personality fits what the line says, and change character when the viewpoint changes " +
        ("(claim, then the evidence, then the other side, then the verdict). " if ids else "(claim, then Pixel's evidence, then Shade's other side, then Vee's verdict). ") +
        "At least 2 different characters in the Short; vee opens and closes. "
        "\"emotion\" = " + "|".join(cast.EMOTIONS) + " and must match the delivery tone. \"pose\" = " + "|".join(cast.POSES) + ", never the same pose twice in a row. "
        "\"backdrop\" = the animated place that fits the scene: " + "|".join(cast.BACKDROPS) + ". "
        "\"action\" = what that character is DOING at the moment the voiceover is said, 3 to 9 English words, concrete and visible ('holds a magnifier up to a glowing disc'), not a feeling. "
        "\"prop\" (optional) = the ONE thing the character holds in this scene if the words are about it: " + "|".join(cast.PROPS) + "; leave it out when nothing fits."
    )


CAST_RULE = cast_rule()  # the default (no casting plan); kept for older callers and tests
SCENE_RULE = (
    "SCENE BUILDING (picture layer, English): \"image_query\" = 2-4 English words to find a REAL freely licensed photo or old artwork of a place, object, animal or event "
    "(no brand or character names), or an empty string. \"scene\" = a brief for an ORIGINAL comic-style background picture: "
    "\"setting\" (a specific place with 2 or 3 concrete objects), \"time\" (night, golden hour, noon...), \"light\" (cold blue, warm orange, neon...), \"mood\", and \"focus\" "
    "(the ONE thing the eye must land on: the thing the voiceover is talking about). No named franchise characters, no text in the picture. "
    "Change place or light between neighbouring scenes so the video feels like it moves."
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


# One worked sample of the layered shape. It is on a topic that belongs to no channel, so it teaches format, pacing and cue words but not content.
_EXAMPLE = {
    "title": "Why your phone dies in the cold",
    "description": "Your battery is not really empty in the cold. Here is what actually happens inside it, and the one-minute fix. Which season troubles your phone more?",
    "tags": ["phone battery", "winter tips", "lithium ion", "tech facts", "battery life"],
    "scenes": [
        {"type": "title_card", "voiceover": "ठंड में फ़ोन की बैटरी अचानक इतनी जल्दी क्यों गिर जाती है?",
         "delivery": {"tone": "curious", "pace": "normal", "pause_after": "short", "emphasis": ["क्यों"]},
         "screen": {"visual": {"title": "COLD KILLS BATTERIES?", "subtitle": "Or does it?"}, "beats": [{"text": "WHY?", "cue": "क्यों", "icon": "question"}]},
         "stage": {"character": "vee", "emotion": "excited", "pose": "wave", "backdrop": "city", "action": "waves while holding a shivering phone"},
         "picture": {"image_query": "snowy street winter", "scene": {"setting": "a snowy street with a lamp post and a bench", "time": "early morning", "light": "cold blue", "mood": "curious", "focus": "a phone on the bench showing a low battery"}}},
        {"type": "text_point", "voiceover": "आपकी बैटरी असल में ख़त्म नहीं होती। ठंड में उसके अंदर की रासायनिक क्रिया धीमी पड़ जाती है।",
         "delivery": {"tone": "dramatic", "pace": "slow", "pause_after": "short", "emphasis": ["ख़त्म", "धीमी"]},
         "screen": {"visual": {"text": "SLOWER REACTION"}, "beats": [{"text": "SLOWER", "cue": "धीमी", "icon": "bolt"}]},
         "stage": {"character": "pixel", "emotion": "think", "pose": "point_up", "backdrop": "lab", "action": "points a magnifier at a glowing battery cell"},
         "picture": {"image_query": "lithium ion battery cell", "scene": {"setting": "a science bench with a cutaway battery and tiny glowing particles", "time": "night", "light": "teal lab", "mood": "mysterious", "focus": "slow glowing particles inside the battery"}}},
        {"type": "text_point", "voiceover": "तब फ़ोन को बिजली कम मिलती है, और स्क्रीन पर बैटरी अचानक गिरती दिखती है।",
         "delivery": {"tone": "hushed", "pace": "slow", "pause_after": "none", "emphasis": ["गिरती"]},
         "screen": {"visual": {"text": "FALSE DROP"}, "beats": [{"text": "FALSE DROP", "cue": "गिरती", "icon": "fire"}]},
         "stage": {"character": "shade", "emotion": "smug", "pose": "present", "backdrop": "storm", "action": "freezes a battery icon with an icy hand"},
         "picture": {"image_query": "", "scene": {"setting": "a frozen mountain pass with drifting snow and ice crystals", "time": "dusk", "light": "icy violet", "mood": "ominous", "focus": "a battery icon covered in frost"}}},
        {"type": "text_point", "voiceover": "घबराइए मत। फ़ोन को जेब में रखकर गरम कीजिए, तो बैटरी अक्सर वापस आ जाती है।",
         "delivery": {"tone": "warm", "pace": "normal", "pause_after": "short", "emphasis": ["गरम"]},
         "screen": {"visual": {"text": "WARM IT UP"}, "beats": [{"text": "WARM IT UP", "cue": "गरम", "icon": "star"}]},
         "stage": {"character": "spark", "emotion": "happy", "pose": "cheer", "backdrop": "nature", "action": "tucks a phone into a jacket pocket and grins"},
         "picture": {"image_query": "winter jacket pocket", "scene": {"setting": "a cosy cabin porch with a mug and a wool blanket", "time": "golden hour", "light": "warm orange", "mood": "relieved", "focus": "a phone glowing warm in a jacket pocket"}}},
        {"type": "outro_card", "voiceover": "तुम्हारा फ़ोन ठंड में तंग करता है या गर्मी में? कमेंट में बताओ, और फॉलो करो।",
         "delivery": {"tone": "playful", "pace": "normal", "pause_after": "long", "emphasis": ["ठंड", "गर्मी"]},
         "screen": {"visual": {"title": "COLD OR HOT?", "subtitle": "Tell us below"}, "beats": []},
         "stage": {"character": "vee", "emotion": "happy", "pose": "wave", "backdrop": "stage", "action": "holds up two cards, one icy and one sunny"},
         "picture": {"image_query": "", "scene": {"setting": "a bright stage with a snowflake banner on one side and a sun banner on the other", "time": "day", "light": "bright neutral", "mood": "playful", "focus": "the two banners"}}},
    ],
}
EXAMPLE_SCRIPT = json.dumps(_EXAMPLE, ensure_ascii=False, indent=1)

STYLE_RULES = (
    "WRITE LIKE A DIRECTOR, not a summariser.\n"
    "HOOK (scene 1 voiceover, 6 to 10 words, ONE sentence, the surprise is understood within the first 2 seconds): pick the strongest of: (a) a claim most people get wrong, (b) a question the viewer cannot answer yet, (c) a detail they missed. "
    "Name the specific person/thing in the first six words. NEVER open with a greeting, 'aaj hum', 'doston', the channel name or 'in this video'.\n"
    "RETENTION: scene 1 opens ONE loop (something the viewer must know). Every middle scene adds exactly ONE new fact or clue and ends on a line that pulls into the next. "
    "The loop is paid off in the second-to-last scene. Never repeat the hook, never summarise what was just said.\n"
    "SPOKEN HINDI: write as a young Indian friend talks, not textbook Hindi. Sentences of 12 words or fewer (never more than 16), one idea each, everyday words. "
    "English words people really use are written in Devanagari (थ्योरी, फैन्स, ट्रेलर). Names are written as pronounced. Never use Latin letters or digits in a voiceover, and avoid heavy words that are hard to say aloud. Write nukta and chandrabindu correctly (ज़, फ़, हँ). "
    "Write every number, year and unit as spoken words, never digits. Use । ? ! and commas to place the pauses; land a punchy point in a short sentence.\n"
    "ON-SCREEN TEXT is not a subtitle: a text_point text is a 1 to 4 word keyword, never a sentence. A beat's cue MUST be one word copied letter for letter from THAT scene's voiceover, at the moment the beat should pop.\n"
    "CALL TO ACTION (last scene, at most 16 words): one concrete question about the topic that is easy to answer in the comments (A or B, or 'which one'), then ask to follow. Not a generic 'like and subscribe'.\n"
    "BUDGET: hook 6-10 words, middle scenes 14-24 words each, last scene at most 16."
)

PROMPT_TEMPLATE = """{language}
{voiceover_rule}
{delivery_rule}
{cast_rule}
{scene_rule}
{style_rules}

Write a {target_seconds}-second YouTube Short script.

Series today: {theme}
Format for today: {format_hint}
Topic: {topic}
Angle: {angle}
Audience: {audience}
Tone: {tone}
Suggested scene order: {scene_mix} (you may add 1-2 text_point scenes in the middle)
{brief_block}
Rules:
- {rules}
- Any code must be correct and runnable as shown, at most 6 lines of at most 40 characters.
- 4 to 7 scenes total. The WHOLE voiceover must stay under {max_words} words, so the video is under 60 seconds.
- Use these scene types only:
{scene_types}

FORMAT SAMPLE (shows the layered JSON shape, hook style, pacing, character choices and cue words only; NEVER reuse its facts or wording):
{example}

Respond with ONLY a JSON object for YOUR topic, no markdown fences, no commentary, same keys and layers as the sample.
"""


def _layer(s: dict[str, Any], name: str) -> dict[str, Any]:
    v = s.get(name)
    return v if isinstance(v, dict) else {}


def normalize_script(data: dict[str, Any]) -> dict[str, Any]:
    """Validates and cleans the model's JSON (it is untrusted data): fixed types, strings only, sane sizes. Accepts the layered shape
    (voiceover / delivery / screen / stage / picture) and the older flat shape; returns the flat scene the renderer reads."""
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
        screen, stage, picture = _layer(s, "screen"), _layer(s, "stage"), _layer(s, "picture")
        spoken = s.get("voiceover") if s.get("voiceover") is not None else s.get("narration")
        narration = voiceover.strip_directions(spoken)  # spoken words only: a direction or label that slipped in is dropped here
        if not narration:
            continue
        stype = s.get("type") if s.get("type") in SCENE_FIELDS else "text_point"
        vis_in = screen.get("visual") if isinstance(screen.get("visual"), dict) else s.get("visual") if isinstance(s.get("visual"), dict) else {}
        visual = {k: str(vis_in.get(k, ""))[:400] for k in SCENE_FIELDS[stype]}
        if stype == "code_snippet":  # the renderer shows 6 lines; never cut a line in the middle, drop whole extra lines instead
            visual["code"] = "\n".join(visual["code"].replace("\r", "").split("\n")[:6])
        if stype == "text_point" and not visual["text"]:
            visual["text"] = "" if DEVANAGARI.search(narration) else narration[:120]
        beats_in = screen["beats"] if "beats" in screen else s.get("beats")
        scene: dict[str, Any] = {"type": stype, "narration": narration[:600], "visual": visual, "beats": clean_beats(beats_in)}
        prior = s.get("cast") if isinstance(s.get("cast"), dict) else {}
        picked = cast.clean_cast({**prior, **s, **stage})
        if picked:
            scene["cast"] = picked
        action = cast.clean_action(stage.get("action") or s.get("action"))
        if action:
            scene["action"] = action
        scene["delivery"] = voiceover.clean_delivery(s.get("delivery"), scene["narration"], s.get("mood"))
        brief = cast.clean_brief(picture.get("scene") or s.get("scene_brief"))
        if brief:
            scene["scene_brief"] = brief
        art_in = picture.get("art") or s.get("art") or cast.compose_art(brief)
        for key, value, limit in (("image_query", picture.get("image_query") or s.get("image_query"), 60), ("art", art_in, 240)):  # English only: they go to a photo search / image model
            v = " ".join(str(value or "").split())[:limit]
            if v and not DEVANAGARI.search(v):
                scene[key] = v
        scenes.append(scene)
    if len(scenes) < 3:
        raise ValueError(f"script has only {len(scenes)} usable scenes")
    tags = [str(t).strip().lstrip("#")[:30] for t in (data["tags"] if isinstance(data["tags"], list) else []) if str(t).strip()][:8]
    return {
        "title": " ".join(str(data["title"]).split())[:100] or "HeroVerse Short",
        "description": str(data["description"]).strip()[:4000],
        "tags": tags,
        "scenes": scenes,
    }


def to_writer_shape(script: dict[str, Any]) -> dict[str, Any]:
    """The flat script back into the layered shape the writer and the editor speak (used for the review pass)."""
    scenes = []
    for s in script["scenes"]:
        c = s.get("cast") or {}
        picture: dict[str, Any] = {"image_query": s.get("image_query", "")}
        if s.get("scene_brief"):
            picture["scene"] = s["scene_brief"]
        elif s.get("art"):
            picture["art"] = s["art"]
        scenes.append({
            "type": s["type"], "voiceover": s["narration"],
            "delivery": {k: v for k, v in (s.get("delivery") or {}).items() if k != "inferred"},
            "screen": {"visual": s.get("visual", {}), "beats": s.get("beats", [])},
            "stage": {**{k: c[k] for k in ("character", "emotion", "pose", "backdrop", "prop") if k in c}, "action": s.get("action", "")},
            "picture": picture,
        })
    return {"title": script["title"], "description": script["description"], "tags": script["tags"], "scenes": scenes}


MAX_WORDS = 125  # about 54 seconds of speech


def brief_block(brief: dict[str, Any] | None) -> str:
    if not brief:
        return ""
    lines = ["Production brief (use it; it came from the channel owner's idea):"]
    if brief.get("key_points"):
        lines.append("- Points to teach, in order: " + " | ".join(brief["key_points"]))
    if brief.get("hooks"):
        lines.append("- Hook candidates (use the strongest, or write a better one): " + " | ".join(brief["hooks"]))
    if brief.get("payoff"):
        lines.append(f"- The loop to open in scene 1 and pay off near the end: {brief['payoff']}")
    if brief.get("visual_motif"):
        lines.append(f"- One visual motif to repeat across the scenes (so the video feels designed): {brief['visual_motif']}")
    lines.append(f"- Viewer level: {brief.get('level', 'intermediate')}")
    if brief.get("needs_code"):
        lines.append("- Include a short code_snippet that shows it.")
    return "\n".join(lines) + "\n"


DEFAULT_RULES = "Only state things you are sure are correct. No invented statistics, no quotes from real people."


def write_script(*, topic: str, angle: str, niche_config: dict[str, Any], target_seconds: int = 45, api_key: str | None = None,
                 plan_entry: dict[str, Any] | None = None, brief: dict[str, Any] | None = None, cast_plan: dict[str, Any] | None = None) -> dict[str, Any]:
    plan_entry = plan_entry or {}
    prompt = PROMPT_TEMPLATE.format(
        language=LANGUAGE_RULE, voiceover_rule=VOICEOVER_RULE, delivery_rule=DELIVERY_RULE, cast_rule=cast_rule(cast_plan), scene_rule=SCENE_RULE, style_rules=STYLE_RULES,
        example=EXAMPLE_SCRIPT, format_hint=plan_entry.get("format_hint") or "any concrete, visual story", topic=topic, angle=angle, audience=niche_config["audience"],
        tone=niche_config["tone"], target_seconds=target_seconds, theme=plan_entry.get("theme", "General"),
        scene_mix=", ".join(plan_entry.get("scene_mix", [])) or "your choice", scene_types=SCENE_TYPES, brief_block=brief_block(brief), max_words=MAX_WORDS,
        rules=niche_config.get("rules", DEFAULT_RULES),
    )
    last: Exception | None = None
    for _ in range(2):  # one fresh try if the first answer is unusable
        try:
            return script_lint.autofix(normalize_script(llm.generate_json(prompt, api_key)))[0]
        except ValueError as e:
            last = e
    raise ValueError(f"Gemini script unusable twice: {last}")


REVIEW_TEMPLATE = """{language}
{voiceover_rule}
{delivery_rule}
{cast_rule}
{scene_rule}
{style_rules}

You are a strict editor and director for YouTube Shorts. Improve this draft script. Keep the topic and the layered JSON shape.

Topic: {topic}
Audience: {audience} (level: {level})
Draft (JSON):
{draft}

Problems already found by an automatic checker (fix every one):
{known_issues}

Also check and fix:
1. HOOK: the first voiceover must make a viewer stay in 3 seconds (see HOOK above). If it is generic, rewrite it.
2. ACCURACY: {rules} Remove or fix anything you are not sure of.
3. RETENTION: one loop opened in scene 1 and paid off near the end; every middle scene adds one new thing; no filler, no repeats.
4. LENGTH: whole voiceover under {max_words} words (now {words}).
5. VOICEOVER PURITY: each voiceover is only spoken Hindi in Devanagari. Move anything else (directions, on-screen words, picture notes) into its own layer or delete it. Numbers as words.
6. CHARACTERS AND ACTING: each scene's character fits its line (see the cast above), the action is a concrete visible 3-9 word action matching the voiceover, the emotion matches the delivery tone, tones vary.
7. SCENE BUILDING: each picture brief names a specific setting, time, light and one focus that is exactly what the voiceover talks about; neighbouring scenes change place or light.
8. Code: at most 6 lines, at most 40 characters per line, runnable as shown.
9. The last scene is the one-question call to action.

Respond with ONLY the improved JSON object (same keys: title, description, tags, scenes, each scene layered), no commentary.
"""


def review_script(script: dict[str, Any], *, topic: str, niche_config: dict[str, Any], brief: dict[str, Any] | None = None, api_key: str | None = None,
                  cast_plan: dict[str, Any] | None = None) -> tuple[dict[str, Any], bool]:
    """One editor pass. Returns (script, improved). Any failure or a worse result keeps the original: the review can only help, never block."""
    from .pacing import estimate_seconds

    words = sum(len(s["narration"].split()) for s in script["scenes"])
    issues = script_lint.lint(script)
    prompt = REVIEW_TEMPLATE.format(
        language=LANGUAGE_RULE, voiceover_rule=VOICEOVER_RULE, delivery_rule=DELIVERY_RULE, cast_rule=cast_rule(cast_plan), scene_rule=SCENE_RULE, style_rules=STYLE_RULES,
        known_issues="\n".join(f"- {m}" for m in script_lint.fixes_text(issues, 8)) or "- none found", topic=topic, audience=niche_config["audience"],
        level=(brief or {}).get("level", "intermediate"), draft=json.dumps(to_writer_shape(script), ensure_ascii=False), max_words=MAX_WORDS, words=words,
        rules=niche_config.get("rules", DEFAULT_RULES),
    )
    try:
        better = script_lint.autofix(normalize_script(llm.generate_json(prompt, api_key, temperature=0.4)))[0]
    except Exception as e:  # noqa: BLE001
        print(f"    review pass skipped ({type(e).__name__})")
        return script, False
    if estimate_seconds(better["scenes"]) > 58 and estimate_seconds(better["scenes"]) >= estimate_seconds(script["scenes"]):
        return script, False  # the "improvement" is longer and too long: keep the draft
    if script_lint.score(script_lint.lint(better)) < script_lint.score(issues) - 0.5:
        return script, False  # the editor made the mechanical checks worse (longer sentences, lost CTA, leaked directions): keep the draft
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
