"""The cast and the look of a normal Short: who is on screen, how they feel, and which animated backdrop fits the words.

The characters and backdrops themselves are drawn in code (templates/characters.js, templates/backdrops.js); this module only knows their
ids, so the script writer can pick from them and the renderer never receives something it cannot draw. Everything here is offline and pure.
"""
from __future__ import annotations

import re
from typing import Any

CHARACTERS: dict[str, str] = {
    "vee": "friendly robot host: intros, outros, explaining, calm facts",
    "spark": "young hero: hype, power, action, good news",
    "shade": "hooded villain: threats, dark secrets, danger, the other side",
    "pixel": "nerdy theory detective: clues, hidden details, 'did you notice', numbers",
}
# The full character bible of the mascots. Their faces and bodies are drawn in code (templates/characters.js); this is who they ARE, so the script writer
# can write them as people: what each one wants, how each one talks, when to use each. Used in the writer prompt and in the shot list.
PROFILES: dict[str, dict[str, Any]] = {
    "vee": {
        "name": "Vee", "role": "the host: the viewer's guide and the one who asks the closing question",
        "look": "friendly round robot with a white shell, glowing teal eyes and a small antenna",
        "personality": "calm, warm, curious, never sarcastic; the viewer's best friend who always knows one more thing",
        "speaks": "plain short sentences, direct address ('tum'), opens with the hook and closes with the question",
        "use_for": "the hook, the set-up, calm facts, the closing call to action", "emotions": ("excited", "happy", "neutral", "think"),
        "poses": ("wave", "present", "point_up"), "voice_tone": ("warm", "excited", "curious"),
    },
    "spark": {
        "name": "Spark", "role": "the hero: the energy of the story, everything good, brave and powerful",
        "look": "young hero with spiky dark hair, a bright blue suit with a gold bolt emblem, a red cape and mask",
        "personality": "bold, cheerful, a little reckless; gets excited first and thinks second",
        "speaks": "short punchy lines, exclamations, 'dekho!'",
        "use_for": "power, wins, good news, action, hype", "emotions": ("excited", "happy", "angry", "shock"),
        "poses": ("fists", "cheer", "point_up"), "voice_tone": ("excited", "urgent", "playful"),
    },
    "shade": {
        "name": "Shade", "role": "the dark side: the threat, the secret, the other side of the argument",
        "look": "hooded villain with violet skin, glowing eyes, a dark purple cape and a claw emblem",
        "personality": "calm, sly and confident; never shouts, always a step ahead",
        "speaks": "low and slow, short ominous lines, rhetorical questions",
        "use_for": "danger, dark secrets, villains, the counter-argument, a twist", "emotions": ("smug", "angry", "scared", "neutral"),
        "poses": ("present", "shrug", "point_up"), "voice_tone": ("hushed", "dramatic", "serious"),
    },
    "pixel": {
        "name": "Pixel", "role": "the detective: the one who notices what everyone else missed",
        "look": "curly-haired theory detective with round glasses, an orange suit, a question-mark emblem and a magnifying glass",
        "personality": "nerdy, sharp-eyed, thrilled by small details; 'wait, did you notice?'",
        "speaks": "precise, fast when excited, lists clues, numbers and names",
        "use_for": "clues, hidden details, numbers, proof, 'did you notice'", "emotions": ("think", "shock", "excited", "smug"),
        "poses": ("point_up", "think", "present"), "voice_tone": ("curious", "excited", "serious"),
    },
}
# The saved cast of the channel (engine/characters.py): characters created by the casting director and kept in data/characters.json.
# {id: profile}. The profile has the same keys as PROFILES plus `style` (how the renderer draws them), `voice` and `catchphrase`.
# It is filled for ONE run by `register_custom`, so a saved character can be picked by the writer and drawn by the renderer.
CUSTOM: dict[str, dict[str, Any]] = {}

TONE_EMOTION = {"neutral": "neutral", "excited": "excited", "curious": "think", "dramatic": "shock", "warm": "happy", "reverent": "happy",
                "serious": "neutral", "playful": "happy", "hushed": "scared", "urgent": "angry", "sad": "sad"}
EMOTIONS = ("neutral", "happy", "excited", "shock", "angry", "sad", "think", "smug", "scared")
POSES = ("idle", "wave", "point_up", "cheer", "think", "present", "fists", "shrug")
BACKDROPS = ("city", "space", "storm", "stage", "tech", "lab", "vault", "nature")

# scene type -> (character, emotion, pose) when the writer gave none
TYPE_DEFAULTS: dict[str, tuple[str, str, str]] = {
    "title_card": ("vee", "excited", "wave"),
    "outro_card": ("vee", "happy", "wave"),
    "stat_card": ("pixel", "shock", "point_up"),
    "code_snippet": ("pixel", "think", "present"),
    "comparison": ("spark", "smug", "present"),
    "text_point": ("vee", "neutral", "present"),
}

BACKDROP_WORDS: dict[str, tuple[str, ...]] = {
    "space": ("space", "planet", "galaxy", "universe", "star", "cosmic", "alien", "asteroid", "moon", "orbit", "nasa", "infinity", "अंतरिक्ष", "ग्रह", "ब्रह्मांड", "तारे", "चाँद", "चांद"),
    "storm": ("storm", "thunder", "lightning", "rain", "flood", "disaster", "hurricane", "weather", "तूफान", "तूफ़ान", "बिजली", "बारिश"),
    "tech": ("ai", "code", "bug", "server", "software", "app", "data", "hack", "cyber", "robot", "computer", "internet", "digital", "algorithm", "कोड", "कंप्यूटर", "डेटा"),
    "lab": ("science", "lab", "experiment", "chemical", "dna", "virus", "formula", "radiation", "mutant", "serum", "प्रयोग", "विज्ञान", "रसायन"),
    "vault": ("secret", "vault", "heist", "treasure", "hidden", "mystery", "classified", "lock", "trap", "prison", "रहस्य", "राज़", "खजाना", "ख़ज़ाना", "तिजोरी"),
    "stage": ("show", "stage", "concert", "movie", "film", "trailer", "award", "fan", "premiere", "release", "cast", "फिल्म", "फ़िल्म", "सीरीज"),
    "nature": ("forest", "jungle", "mountain", "river", "ocean", "sea", "animal", "tree", "nature", "island", "earth", "जंगल", "पहाड़", "नदी", "समुद्र", "प्रकृति"),
    "city": ("city", "hero", "villain", "battle", "fight", "power", "justice", "save", "crime", "rooftop", "suit", "शहर", "हीरो", "विलेन", "लड़ाई", "ताकत", "ताक़त"),
}
EMOTION_WORDS: dict[str, tuple[str, ...]] = {
    "shock": ("shocking", "unbelievable", "wow", "insane", "crazy", "never", "सच", "हैरान", "चौंक"),
    "scared": ("danger", "dark", "threat", "fear", "trap", "doom", "खतरा", "ख़तरा", "डर", "अंधेरा"),
    "angry": ("angry", "revenge", "war", "betray", "rage", "गुस्सा", "धोखा", "बदला"),
    "excited": ("new", "win", "best", "epic", "power", "amazing", "wins", "जीत", "कमाल", "धमाका"),
    "think": ("why", "how", "theory", "clue", "maybe", "did you", "क्यों", "कैसे", "थ्योरी"),
    "smug": ("secret", "truth", "actually", "सच्चाई", "असल"),
    "sad": ("sad", "lost", "death", "end", "loss", "दुख", "मौत", "अंत"),
}


def register_custom(profiles: dict[str, dict[str, Any]]) -> None:
    """Makes the saved characters known for this run (replaces the previous set). Ids of the four mascots can never be replaced."""
    CUSTOM.clear()
    for cid, p in profiles.items():
        if cid not in CHARACTERS and isinstance(p, dict) and p.get("style"):
            CUSTOM[cid] = p


def known_ids() -> set[str]:
    """Every character id the writer may pick and the renderer can draw: the four mascots plus the saved cast."""
    return set(CHARACTERS) | set(CUSTOM)


def profile_block(ids: list[str] | None = None) -> str:
    """The cast as a paragraph for the writer prompt: who each character is, how they talk, and when to use them.
    `ids` = only these characters (this Short's casting plan); None = the four mascots and every saved character."""
    pool: dict[str, dict[str, Any]] = {**PROFILES, **CUSTOM}
    keys = [k for k in ids if k in pool] if ids else list(pool)
    rows = []
    for k in keys:
        p = pool[k]
        row = (f"- {k} ({p['name']}): {p['role']}. Looks: {p['look']}. Personality: {p['personality']}. Speaks: {p.get('speaks', '')}. Use for: {p.get('use_for', '')}. "
               f"Best emotions: {', '.join(p['emotions'])}.")
        if p.get("voice"):
            row += f" Voice: {p['voice']}."
        if p.get("catchphrase"):
            row += f" Catchphrase: {p['catchphrase']}."
        rows.append(row)
    return "\n".join(rows)


BRIEF_KEYS = ("setting", "time", "light", "mood", "focus")


def clean_brief(raw: Any) -> dict[str, str]:
    """The writer's scene brief (untrusted): only the five known keys, short English strings, no Devanagari (it goes to an image model)."""
    raw = raw if isinstance(raw, dict) else {}
    out = {}
    for k in BRIEF_KEYS:
        v = " ".join(str(raw.get(k, "")).split())[:90]
        if v and not re.search("[\u0900-\u097f]", v):
            out[k] = v
    return out


def compose_art(brief: dict[str, str]) -> str:
    """One background-picture sentence from a scene brief: where, when, in what light, what mood, and what the eye should land on."""
    if not brief:
        return ""
    where = brief.get("setting", "")
    parts = [where.rstrip(".") if where else ""]
    if brief.get("time"):
        parts.append(brief["time"])
    if brief.get("light"):
        parts.append(brief["light"] + " lighting")
    if brief.get("mood"):
        parts.append(brief["mood"] + " mood")
    if brief.get("focus"):
        parts.append("the eye is drawn to " + brief["focus"])
    return (", ".join(p for p in parts if p) + ", comic style")[:240]


def clean_action(raw: Any) -> str:
    """What the character DOES in this scene (acting note), English only, short."""
    v = " ".join(str(raw or "").split())[:140]
    return "" if re.search("[\u0900-\u097f]", v) else v


def _hits(words: tuple[str, ...], blob: str) -> int:
    n = 0
    for w in words:
        if w.isascii():
            tail = r"(?![a-z])" if len(w) <= 4 else ""  # short words match whole words only ("ai" is not "air", "sun" is not "Sunday")
            n += bool(re.search(rf"(?<![a-z]){re.escape(w)}" + tail, blob))
        else:
            n += w in blob
    return n


def scene_text(scene: dict[str, Any], topic: str = "") -> str:
    """Everything a scene says or shows, lower-cased, for keyword matching."""
    vis = scene.get("visual") or {}
    parts = [topic, str(scene.get("narration", "")), str(scene.get("image_query", "")), *[str(v) for v in vis.values()], *[str(b.get("text", "")) for b in scene.get("beats") or []]]
    return " ".join(parts).lower()


def infer_backdrop(text: str, fallback: str = "city") -> str:
    blob = text.lower()
    best = max(BACKDROP_WORDS, key=lambda k: _hits(BACKDROP_WORDS[k], blob))
    return best if _hits(BACKDROP_WORDS[best], blob) else fallback


def infer_emotion(text: str, fallback: str = "neutral") -> str:
    blob = text.lower()
    best = max(EMOTION_WORDS, key=lambda k: _hits(EMOTION_WORDS[k], blob))
    return best if _hits(EMOTION_WORDS[best], blob) else fallback


def clean_cast(raw: Any) -> dict[str, str]:
    """The model's (untrusted) cast fields -> only values the renderer can draw."""
    raw = raw if isinstance(raw, dict) else {}
    out: dict[str, str] = {}
    for key, allowed in (("character", known_ids()), ("emotion", EMOTIONS), ("pose", POSES), ("backdrop", BACKDROPS)):
        v = str(raw.get(key, "")).strip().lower().replace(" ", "_")
        if v in allowed:
            out[key] = v
    return out


def assign(scenes: list[dict[str, Any]], topic: str = "") -> list[dict[str, Any]]:
    """Gives every scene `cast` = {character, emotion, pose, backdrop, second?}. The writer's choices win; the rest is inferred.
    Backdrops change only when the words change (a same-place run keeps its backdrop), and the same character never gets the same pose twice in a row."""
    prev_backdrop = ""
    prev_pose = ""
    for i, s in enumerate(scenes):
        given = clean_cast({**(s.get("cast") or {}), **{k: s.get(k) for k in ("character", "emotion", "pose", "backdrop") if s.get(k)}})
        char, emo, pose = TYPE_DEFAULTS.get(s.get("type", ""), TYPE_DEFAULTS["text_point"])
        text = scene_text(s, topic)
        char = given.get("character", char)
        deliv = s.get("delivery") or {}
        tone = None if deliv.get("inferred") else deliv.get("tone")  # the voice and the face must agree: an excited voice never gets a sleepy face
        if given.get("emotion"):
            emo = given["emotion"]
        elif tone in TONE_EMOTION and tone != "neutral":
            emo = TONE_EMOTION[tone]
        elif s.get("type") in (None, "text_point", "stat_card"):
            emo = infer_emotion(text, emo)
        pose = given.get("pose", pose)
        if pose == prev_pose and "pose" not in given:
            pose = POSES[(POSES.index(pose) + 3) % len(POSES)]
        backdrop = given.get("backdrop") or infer_backdrop(text, fallback=prev_backdrop or BACKDROPS[(i * 3) % len(BACKDROPS)])
        cast = {"character": char, "emotion": emo, "pose": pose, "backdrop": backdrop}
        if s.get("type") == "comparison":
            cast["second"] = "shade" if char != "shade" else "spark"
        s["cast"] = cast
        prev_backdrop, prev_pose = backdrop, pose
    return scenes
