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
POSES = ("idle", "wave", "point_up", "cheer", "think", "present", "fists", "shrug", "explain", "hold")
# What a character can HOLD in the right hand (drawn in code, templates/characters.js). Picked from what the scene shows or does.
PROPS = ("magnifier", "phone", "coin", "book", "key", "trophy", "bulb", "rocket", "heart", "sword", "torch", "staff", "gift", "laptop")
# prop -> words (English / Hinglish / Devanagari) that make a scene show it. The stage ACTION is checked first (it says what the hands do), then the voiceover.
PROP_WORDS: dict[str, tuple[str, ...]] = {
    "magnifier": ("magnifier", "magnify", "clue", "detective", "investigate", "inspect", "zoom in", "मैग्निफ", "जासूस", "जांच"),
    "phone": ("phone", "mobile", "smartphone", "screen time", "whatsapp", "instagram", "फोन", "फ़ोन", "मोबाइल"),
    "coin": ("money", "paisa", "paise", "rupee", "rupaye", "salary", "profit", "price", "invest", "gold", "cash", "पैसा", "पैसे", "रुपया", "रुपये", "कमाई", "सोना", "अमीर"),
    "book": ("book", "story", "read", "study", "lesson", "history", "किताब", "कहानी", "पढ़", "पढ़ाई", "इतिहास"),
    "key": ("key", "unlock", "password", "secret code", "चाबी", "ताला", "पासवर्ड"),
    "trophy": ("trophy", "winner", "champion", "award", "medal", "record", "first place", "ट्रॉफी", "विजेता", "चैंपियन", "इनाम", "रिकॉर्ड"),
    "bulb": ("idea", "trick", "tip", "solution", "genius", "आइडिया", "तरकीब", "उपाय", "दिमाग"),
    "rocket": ("rocket", "launch", "space", "mission", "रॉकेट", "अंतरिक्ष", "उड़ान"),
    "heart": ("love", "heart", "health", "kind", "care", "family", "प्यार", "दिल", "सेहत", "परिवार"),
    "sword": ("sword", "battle", "war", "warrior", "तलवार", "युद्ध", "लड़ाई", "योद्धा"),
    "torch": ("torch", "flame", "cave", "मशाल", "आग", "अंधेरा"),
    "staff": ("staff", "wizard", "magic", "sage", "monk", "छड़ी", "जादू", "ऋषि", "साधु"),
    "gift": ("gift", "surprise", "reward", "bonus", "तोहफा", "उपहार", "इनाम"),
    "laptop": ("laptop", "computer", "coding", "code", "website", "software", "लैपटॉप", "कंप्यूटर", "वेबसाइट"),
}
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


def infer_prop(scene: dict[str, Any]) -> str:
    """What the character holds: the stage ACTION first (it says what the hands do), then the voiceover. "" when no word matches (nothing is guessed)."""
    for blob in (str(scene.get("action", "")).lower(), (str(scene.get("narration", "")) + " " + str((scene.get("visual") or {}).get("text", ""))).lower()):
        if not blob.strip():
            continue
        score = {p: _hits(w, blob) for p, w in PROP_WORDS.items()}
        best = max(score, key=lambda k: score[k])
        if score[best] > 0:
            return best
    return ""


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
    for key, allowed in (("character", known_ids()), ("emotion", EMOTIONS), ("pose", POSES), ("backdrop", BACKDROPS), ("prop", PROPS)):
        v = str(raw.get(key, "")).strip().lower().replace(" ", "_")
        if v in allowed:
            out[key] = v
    return out


# What each mascot is FOR, as words of the script: a scene that talks about danger goes to Shade, clues and numbers to Pixel, power and wins to Spark, the rest to Vee.
CHAR_WORDS: dict[str, tuple[str, ...]] = {
    "spark": ("hero", "power", "win", "wins", "fight", "battle", "save", "brave", "strong", "epic", "victory", "हीरो", "ताकत", "ताक़त", "जीत", "लड़ाई", "बहादुर", "शक्ति"),
    "shade": ("villain", "dark", "secret", "threat", "danger", "trap", "betray", "doom", "evil", "enemy", "विलेन", "खतरा", "ख़तरा", "अंधेरा", "धोखा", "दुश्मन", "राज़", "रहस्य"),
    "pixel": ("clue", "theory", "detail", "number", "proof", "notice", "hidden", "evidence", "why", "how", "क्लू", "थ्योरी", "सबूत", "छिपा", "क्यों", "कैसे", "आंकड़"),
}


def pick_character(text: str, prev: str = "", fallback: str = "vee") -> str:
    """The mascot whose job matches the words of this scene (a tie keeps the previous one, so the cast does not flip every line)."""
    score = {k: _hits(w, text) for k, w in CHAR_WORDS.items()}
    best = max(score, key=lambda k: (score[k], k == prev))
    return best if score[best] > 0 else fallback


def assign(scenes: list[dict[str, Any]], topic: str = "") -> list[dict[str, Any]]:
    """Gives every scene `cast` = {character, emotion, pose, backdrop, second?}. The writer's choices win; the rest is inferred.
    Backdrops change only when the words change (a same-place run keeps its backdrop), and the same character never gets the same pose twice in a row."""
    prev_backdrop = ""
    prev_pose = ""
    prev_char = ""
    for i, s in enumerate(scenes):
        given = clean_cast({**(s.get("cast") or {}), **{k: s.get(k) for k in ("character", "emotion", "pose", "backdrop", "prop") if s.get(k)}})
        char, emo, pose = TYPE_DEFAULTS.get(s.get("type", ""), TYPE_DEFAULTS["text_point"])
        text = scene_text(s, topic)
        if "character" not in given and s.get("type") in (None, "text_point"):
            char = pick_character(text, prev_char, char)  # the script decides who is on screen, not only the scene type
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
        prop = given.get("prop") or (infer_prop(s) if s.get("type") in (None, "text_point") else "")  # cards keep both hands free
        if prop:
            pose = "hold"  # the free hand carries it
        elif pose == "hold":
            pose = "explain"
        backdrop = given.get("backdrop") or infer_backdrop(text, fallback=prev_backdrop or BACKDROPS[(i * 3) % len(BACKDROPS)])
        cast = {"character": char, "emotion": emo, "pose": pose, "backdrop": backdrop, **({"prop": prop} if prop else {})}
        if s.get("type") == "comparison":
            cast["second"] = "shade" if char != "shade" else "spark"
        s["cast"] = cast
        prev_backdrop, prev_pose, prev_char = backdrop, pose, char
    return scenes


# ------------------------------------------------------------------ the cast of THIS script, in detail
def _profile_of(cid: str) -> dict[str, Any]:
    return {**PROFILES, **CUSTOM}.get(cid) or {"name": cid, "role": "", "look": "", "personality": "", "speaks": "", "use_for": "", "emotions": (), "poses": (), "voice_tone": ()}


def cast_sheet(scenes: list[dict[str, Any]], topic: str = "") -> list[dict[str, Any]]:
    """A detailed character sheet for every character that really appears in this script (call after `assign`):
    who they are, how they look and talk, which scenes they are in, the emotion ARC they go through, what they do (poses), the first words they say,
    and how the voice should treat them. Offline and pure; used for the shot list, characters.json and the on-screen introduction."""
    by_id: dict[str, dict[str, Any]] = {}
    for i, s in enumerate(scenes):
        c = s.get("cast") or {}
        for role, cid in (("speaker", c.get("character")), ("second", c.get("second"))):
            if not cid:
                continue
            p = _profile_of(cid)
            e = by_id.setdefault(cid, {"id": cid, "name": p.get("name", cid), "role": p.get("role", ""), "look": p.get("look", ""), "personality": p.get("personality", ""), "speaks": p.get("speaks", ""),
                                      "scenes": [], "emotion_arc": [], "poses": [], "first_line": "", "voice_tones": [], "saved": cid in CUSTOM})
            e["scenes"].append(i + 1)
            emo = c.get("emotion") if role == "speaker" else ("angry" if cid == "shade" else "smug")
            if emo and (not e["emotion_arc"] or e["emotion_arc"][-1] != emo):
                e["emotion_arc"].append(emo)
            if c.get("pose") and role == "speaker" and c["pose"] not in e["poses"]:
                e["poses"].append(c["pose"])
            if role == "speaker" and not e["first_line"]:
                e["first_line"] = " ".join(str(s.get("narration", "")).split()[:12])
            tone = (s.get("delivery") or {}).get("tone")
            if tone and role == "speaker" and tone not in e["voice_tones"]:
                e["voice_tones"].append(tone)
    out = list(by_id.values())
    for e in out:
        n = len(e["scenes"])
        e["screen_time"] = f"{n} of {len(scenes)} scenes"
        e["intro_scene"] = e["scenes"][0]
        e["arc_text"] = " -> ".join(e["emotion_arc"]) if e["emotion_arc"] else "neutral"
        e["tag"] = f"{e['name']} - {e['role'].split(':')[0]}"[:48]
    return sorted(out, key=lambda e: e["intro_scene"])


def intros(sheet: list[dict[str, Any]]) -> dict[int, dict[str, str]]:
    """{scene number: {character id: name tag}}: a character is introduced with a name tag on the first scene they are in."""
    out: dict[int, dict[str, str]] = {}
    for e in sheet:
        out.setdefault(e["intro_scene"], {})[e["id"]] = e["tag"]
    return out
