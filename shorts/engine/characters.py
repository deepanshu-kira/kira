"""CHARACTER LAYER: characters are created, described, SAVED and reused, so the channel has a real recurring cast.

Before this layer a normal Short could only use the four built-in mascots, and a story Short invented its people from scratch every time (so
Krishna or Hanuman looked different in every story, and the bible was thrown away when the series ended). Now there is one library for the whole channel,
`data/characters.json` (committed by the workflow like the rest of `data/`), and every Short goes through it:

  casting (normal Shorts)   `make_cast`: one small model call BEFORE the script. It reads the topic, looks at the saved cast and decides who is in this Short
                            and what each one does (`jobs`). If the topic needs a role nobody can play, it BUILDS a new original character: role, personality,
                            how they talk, how they sound, expressions, relations, a catchphrase, a fixed appearance, and a drawing style (colours, hair, emblem)
                            that the renderer uses. New characters are saved at once; the writer gets the cast plan and writes in each one's voice.
  story Shorts              the story bible already builds each person (engine/story_bible.py). Here every bible character is saved, and the next story that
                            needs the same person gets the saved look back (`apply_to_bible`), so the face and the clothes never drift between stories.
                            Reference pictures are reused too (engine/story_art.py, `data/characters/<id>.jpg`).
  after the video           `remember_use` / `remember_bible` count appearances and remember the topics, so a character that is never used is the first to go
                            when the library is full.

Everything the model returns is untrusted data: fixed keys, short strings, hex colours and drawing choices only from allowed lists (the renderer can only draw what
it knows), no Devanagari in anything an image model or the renderer sees, no franchise names. Offline and pure except `make_cast`, which makes one model call and
never blocks a Short: any failure returns an empty plan and the built-in cast is used.
"""
from __future__ import annotations

import colorsys
import json
import re
import zlib
from pathlib import Path
from typing import Any

from . import safejson

from . import cast, llm, story_bible, voiceover

FILE = "characters.json"
SHEET_DIR = "characters"  # reference pictures of story characters: data/characters/<id>.jpg
LIB_VERSION = 1
MAX_CREATED, MAX_STORY = 24, 80
MAX_NEW_PER_SHORT = 2
MAX_CAST = 4
MAX_LIBRARY_SHEETS = 60

DEVANAGARI = re.compile("[\u0900-\u097f]")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
HAIR_STYLES = ("spiky", "curly", "hood", "none", "short", "long", "bun", "ponytail", "bald")
# The finer look of a person, drawn in code (keep every list equal to templates/characters.js LOOK; tests/test_characters.py checks it).
BEARDS = ("none", "stubble", "mustache", "goatee", "full")
HEADGEAR = ("none", "crown", "turban", "cap", "hat", "headband")
OUTFITS = ("suit", "robe", "coat")
AGES = ("kid", "young", "adult", "old")
BUILDS = ("slim", "normal", "broad")
ACCESSORIES = ("none", "scarf", "necklace", "earrings")
MARKS = ("none", "scar", "freckles")
LOOK_DEFAULTS: dict[str, Any] = {"beard": "none", "headgear": "none", "outfit": "suit", "age": "adult", "build": "normal", "accessory": "none", "mark": "none", "hat": None}
LOOK_CHOICES: dict[str, tuple[str, ...]] = {"beard": BEARDS, "headgear": HEADGEAR, "outfit": OUTFITS, "age": AGES, "build": BUILDS, "accessory": ACCESSORIES, "mark": MARKS}
DERIVED_HAIR = ("spiky", "curly", "short", "long", "bun", "ponytail")
# words of a character's description -> the look they imply (the script's own words decide the detail, the model's explicit choice always wins)
LOOK_WORDS: dict[str, dict[str, tuple[str, ...]]] = {
    "headgear": {"crown": ("crown", "king", "queen", "raja", "rani", "emperor", "mukut", "मुकुट", "राजा", "रानी"), "turban": ("turban", "pagdi", "pagri", "safa", "पगड़ी", "साफा"),
                 "cap": ("cap", "टोपी"), "hat": ("hat", "cowboy", "wizard hat"), "headband": ("headband", "hairband")},
    "beard": {"full": ("long beard", "full beard", "white beard", "beard", "दाढ़ी"), "mustache": ("moustache", "mustache", "mooch", "मूंछ", "मूँछ"), "goatee": ("goatee",), "stubble": ("stubble",)},
    "outfit": {"coat": ("lab coat", "coat", "doctor", "scientist", "blazer", "professor"), "robe": ("robe", "kurta", "dhoti", "gown", "saffron", "monk", "sage", "rishi", "priest", "ऋषि", "साधु", "धोती")},
    "age": {"old": ("old man", "old woman", "elderly", "aged", "grandfather", "grandmother", "wise old", "ancient", "बूढ़े", "बुज़ुर्ग", "दादा"), "kid": ("child", "kid", "little boy", "little girl", "toddler", "बच्चा", "बच्ची"), "young": ("teen", "teenager", "young")},
    "build": {"broad": ("broad", "muscular", "strong", "stout", "heavy", "burly", "पहलवान"), "slim": ("slim", "thin", "skinny", "lean", "slender")},
    "accessory": {"scarf": ("scarf", "muffler"), "necklace": ("necklace", "pendant", "mala", "माला"), "earrings": ("earring", "earrings")},
    "mark": {"scar": ("scar",), "freckles": ("freckle", "freckles")},
    "hairStyle": {"bald": ("bald",), "long": ("long hair", "long black hair", "long white hair"), "ponytail": ("ponytail",), "bun": ("bun", "topknot"), "short": ("short hair", "crew cut")},
}


def infer_look(text: str) -> dict[str, Any]:
    """The finer look a description implies ("a wise old king with a long white beard" -> crown, full beard, old). Only keys that a word matched; a first match wins. Pure."""
    blob = " " + re.sub(r"\s+", " ", str(text or "").lower()) + " "
    out: dict[str, Any] = {}
    for key, options in LOOK_WORDS.items():
        for value, words in options.items():
            if any((re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", blob) if w.isascii() else w in blob) for w in words):
                out[key] = value
                break
    if re.search(r"(?<![a-z])(glasses|spectacles)(?![a-z])|चश्मा", blob):
        out["glasses"] = True
    return out
EMBLEMS = ("bolt", "claw", "question", "star", "shield")
EYES = ("normal", "glow")
AVATARS = ("spark", "shade", "pixel")  # the human bodies a new character is built on (templates/characters.js)
COLOR_KEYS = ("skin", "hair", "suit", "suit2", "trim", "boots", "brow")
OPTIONAL_COLOR_KEYS = ("cape", "mask")
# People in stories whose id says nothing about WHO they are: never shared between stories.
GENERIC_IDS = {"king", "raja", "queen", "rani", "prince", "princess", "minister", "mantri", "farmer", "kisan", "merchant", "vyapari", "sage", "rishi", "monk", "sadhu", "guru", "soldier", "sipahi",
               "villager", "boy", "girl", "man", "woman", "child", "brahmin", "thief", "chor", "narrator", "demon", "asura", "devta", "god", "goddess", "old_man", "stranger"}
# Characters of existing franchises must never be created (the channel makes ORIGINAL characters).
FRANCHISE = ("batman", "superman", "spider", "iron man", "ironman", "thor", "hulk", "wonder woman", "flash", "joker", "thanos", "loki", "captain america", "deadpool", "wolverine", "aquaman",
             "black panther", "groot", "venom", "doctor strange", "ant-man", "antman", "robin", "supergirl", "batgirl", "harley", "darth", "vader", "yoda", "mario", "pikachu", "goku", "naruto")
# Also ordinary words: only a NAME is refused for them, not a role or a look that merely uses the word.
COMMON_WORDS = {"flash", "robin", "venom", "joker", "harley", "mario"}

# The drawn bodies of the three human mascots (keep equal to templates/characters.js CHARACTERS).
BASE_STYLES: dict[str, dict[str, Any]] = {
    "spark": {"skin": "#c98a55", "hair": "#1c1233", "hairStyle": "spiky", "suit": "#18b4ff", "suit2": "#0b63d6", "trim": "#ffd93d", "boots": "#ff3b5c", "cape": "#ff3b5c", "mask": "#ff3b5c",
              "emblem": "bolt", "eyes": "normal", "brow": "#1c1233", "glasses": False, "prop": None},
    "shade": {"skin": "#3b2d6b", "hair": "#1a0f33", "hairStyle": "hood", "suit": "#2a1a52", "suit2": "#190e38", "trim": "#ff4d6d", "boots": "#120a26", "cape": "#3a1c70", "mask": None,
              "emblem": "claw", "eyes": "glow", "brow": "#ff4d6d", "glasses": False, "prop": None},
    "pixel": {"skin": "#e0a878", "hair": "#5a2d16", "hairStyle": "curly", "suit": "#ff8a3d", "suit2": "#c9531a", "trim": "#fff2c4", "boots": "#3a2a6e", "cape": None, "mask": None,
              "emblem": "question", "eyes": "normal", "brow": "#5a2d16", "glasses": True, "prop": "magnifier"},
}
SKIN_TONES = ("#f1c27d", "#e0ac69", "#c68642", "#a8693a", "#8d5524", "#6b3f1d", "#f5d0b0", "#d9a066")
HAIR_COLORS = ("#1b1b1b", "#3b2417", "#5a3a1a", "#7a3b12", "#c9a227", "#d8d8e8", "#2a1a52", "#7b1e3a")

CAST_PROMPT = """You are the casting director of the YouTube Shorts channel "{channel}" (audience: {audience}). Before the script is written, decide WHO is in today's Short and build any new character properly.

TODAY'S SHORT
Series: {theme}
Topic: {topic}
Angle: {angle}
{points}
THE CHANNEL'S CAST (they already exist and viewers know them; reuse them):
{roster}

1. CAST: choose 2 to {max_cast} characters from the roster above (ids exactly as written). "vee" is the host and opens and closes. Give each one a "job": one short English sentence on what that character does in THIS Short, in this topic's terms.
2. NEW CHARACTER: create one ONLY when the topic truly needs a role nobody in the roster can play well (a rival, a sidekick, an expert, a witness, a creature in human form). At most {max_new}; zero is a good answer. Never duplicate a roster character. A new character is an ORIGINAL, recurring character of this channel: no name, costume, symbol or look that resembles any existing film, comic, anime or game character, and no real person. Build them as a person, in English / Latin letters:
   - "id" (short lowercase), "name" (one word or two), "hindi" (the name in Devanagari), "role" (who they are and what they want, one sentence), "personality" (3 to 5 traits),
   - "speech" (how their lines are written: length, words, habits), "voice" (how they SOUND, 4 to 8 words, e.g. "quick, bright and a little breathless"), "voice_tone" (up to 3 of: {tones}),
   - "expressions" (how their face shows feeling, one sentence), "relations" (who they are to the cast, one sentence), "catchphrase" (a 2 to 5 word Hinglish line they repeat), "use_for" (when to use them),
   - "avatar" (one of: {avatars}: the body they are drawn on), "appearance": {{"face", "build", "hair", "attire", "ornaments", "signature", "colors"}} (a FIXED look; it must stay the same in every Short),
   - "style" (how the code draws them): {{"skin", "hair", "suit", "suit2", "trim", "boots": hex colours like "#18b4ff"; "cape" and "mask": a hex colour or null; "hair_style": {hair_styles}; "emblem": {emblems}; "eyes": {eyes}; "glasses": true or false; and the finer look: "beard": {beards}; "headgear": {headgear} (with "hat": its hex colour); "outfit": {outfits}; "age": {ages}; "build": {builds}; "accessory": {accessories}; "mark": {marks}}}. The colours AND the finer look must match the appearance text exactly (a wise old king has a crown, a long white beard, a robe and age "old"; a farmer a turban and a moustache; a scientist glasses and a coat) and look clearly different from the roster.

Respond with ONLY a JSON object, no markdown fences, no commentary:
{{"cast": [{{"id": "vee", "job": "..."}}], "new_characters": []}}
"""


# ------------------------------------------------------------------ small helpers
def _clean(v: Any, limit: int) -> str:
    return " ".join(str(v or "").split())[:limit]


def _latin(v: Any, limit: int) -> str:
    """English / Latin text only (it goes to a model, to the renderer or to a file the owner reads); Devanagari is dropped."""
    t = _clean(v, limit)
    return "" if DEVANAGARI.search(t) else t


def _slug(raw: Any, fallback: str = "") -> str:
    return re.sub(r"[^a-z0-9_]+", "_", str(raw or "").lower()).strip("_")[:24] or fallback


def _is_franchise(text: str, name_only: bool = False) -> bool:
    """True when `text` names a character of an existing franchise (whole words only; punctuation and hyphens do not hide it: 'Spider-Man' is caught)."""
    t = " " + re.sub(r"[^a-z0-9]+", " ", str(text).lower()).strip() + " "
    return any(f" {re.sub('[^a-z0-9]+', ' ', w).strip()} " in t for w in FRANCHISE if name_only or w not in COMMON_WORDS)


def _hue_hex(h: float, s: float, v: float) -> str:
    r, g, b = colorsys.hsv_to_rgb(h % 1.0, s, v)
    return "#{:02x}{:02x}{:02x}".format(int(r * 255), int(g * 255), int(b * 255))


def derived_style(seed: str, avatar: str = "spark") -> dict[str, Any]:
    """A complete, always different drawing style from a name alone (used when the model gave no usable colours)."""
    n = zlib.crc32(seed.encode())
    h = (n % 360) / 360.0
    base = dict(BASE_STYLES.get(avatar) or BASE_STYLES["spark"])
    base.update(skin=SKIN_TONES[n % len(SKIN_TONES)], hair=HAIR_COLORS[(n >> 3) % len(HAIR_COLORS)], suit=_hue_hex(h, 0.75, 0.95), suit2=_hue_hex(h, 0.85, 0.65),
                trim=_hue_hex(h + 0.5, 0.55, 1.0), boots=_hue_hex(h + 0.08, 0.6, 0.35), cape=_hue_hex(h + 0.5, 0.8, 0.85) if n % 3 == 0 else None, mask=None,
                emblem=EMBLEMS[(n >> 5) % len(EMBLEMS)], hairStyle=DERIVED_HAIR[(n >> 7) % len(DERIVED_HAIR)], eyes="normal", glasses=bool((n >> 9) % 4 == 0), prop=None)
    base["brow"] = base["hair"]
    return base


def clean_style(raw: Any, avatar: str = "spark", seed: str = "", text: str = "") -> dict[str, Any]:
    """The model's drawing style -> a complete style the renderer can draw: only #rrggbb colours and values from the allowed lists; everything missing is derived."""
    raw = raw if isinstance(raw, dict) else {}
    out = derived_style(seed or "x", avatar if avatar in AVATARS else "spark")
    given = 0
    for k in COLOR_KEYS:
        v = str(raw.get(k, "")).strip()
        if HEX.match(v):
            out[k], given = v.lower(), given + 1
    for k in OPTIONAL_COLOR_KEYS:
        if k in raw:
            v = raw.get(k)
            if HEX.match(str(v or "").strip()):
                out[k], given = str(v).strip().lower(), given + 1
            elif v in (None, "", "none", "null", False):
                out[k] = None
    hs = str(raw.get("hair_style", raw.get("hairStyle", ""))).strip().lower()
    if hs in HAIR_STYLES:
        out["hairStyle"] = hs
    em = str(raw.get("emblem", "")).strip().lower()
    if em in EMBLEMS:
        out["emblem"] = em
    eyes = str(raw.get("eyes", "")).strip().lower()
    if eyes in EYES:
        out["eyes"] = eyes
    if "glasses" in raw:
        out["glasses"] = raw.get("glasses") is True or str(raw.get("glasses")).lower() == "true"
    out["prop"] = "magnifier" if out.get("glasses") and str(raw.get("prop", "")).lower() == "magnifier" else None
    if "brow" not in raw or not HEX.match(str(raw.get("brow", ""))):
        out["brow"] = out["hair"]
    # the finer look: the model's explicit choice wins, then what the description's words imply, then the plain default
    implied = infer_look(text)
    for k, allowed in LOOK_CHOICES.items():
        v = str(raw.get(k, "")).strip().lower()
        out[k] = v if v in allowed else implied.get(k, LOOK_DEFAULTS[k])
    if "hair_style" not in raw and "hairStyle" not in raw and implied.get("hairStyle") in HAIR_STYLES:
        out["hairStyle"] = implied["hairStyle"]
    if out["headgear"] in ("turban", "cap", "hat", "crown", "headband"):
        hv = str(raw.get("hat", "")).strip()
        out["hat"] = hv.lower() if HEX.match(hv) else None
    else:
        out["hat"] = None
    if implied.get("glasses") and "glasses" not in raw:
        out["glasses"] = True
    out["kind"] = "human"
    if given < 3 and "suit" not in raw:  # the model gave (almost) no colours: the derived palette stays, it is already unique
        out["suit"] = derived_style(seed or "x", avatar)["suit"]
    return out


# ------------------------------------------------------------------ the saved library
def path_in(data_dir: Path) -> Path:
    return data_dir / FILE


def load(path: Path) -> dict[str, Any]:
    try:
        data = safejson.read(path)
    except safejson.CorruptStateError as e:  # only the saved looks: a new library is better than no Short
        print(f"::warning::{e}")
        data = None
    if isinstance(data, dict) and isinstance(data.get("characters"), list):
        data["characters"] = [c for c in data["characters"] if isinstance(c, dict) and c.get("id")]
        data.setdefault("version", LIB_VERSION)
        return data
    return {"version": LIB_VERSION, "characters": []}


def _recent(c: dict[str, Any]) -> tuple[str, int]:
    return (str(c.get("last_used") or c.get("first_seen") or ""), int(c.get("appearances") or 0))


def prune(lib: dict[str, Any]) -> dict[str, Any]:
    """Keeps the library small: the least recently used characters go first (never the ones used today)."""
    for kind, cap in (("created", MAX_CREATED), ("story", MAX_STORY)):
        mine = sorted((c for c in lib["characters"] if c.get("kind") == kind), key=_recent, reverse=True)
        drop = {id(c) for c in mine[cap:]}
        lib["characters"] = [c for c in lib["characters"] if id(c) not in drop]
    return lib


def save(path: Path, lib: dict[str, Any]) -> None:
    prune(lib)
    path.parent.mkdir(parents=True, exist_ok=True)
    safejson.write(path, {"version": LIB_VERSION, "characters": lib["characters"]})


def find(lib: dict[str, Any], key: Any) -> dict[str, Any] | None:
    k = str(key or "").strip().lower()
    return next((c for c in lib["characters"] if k and (c["id"] == k or str(c.get("name", "")).lower() == k)), None)


def usable(lib: dict[str, Any]) -> list[dict[str, Any]]:
    """The created characters the renderer can draw (they have a style). Story characters are pictures, not drawings, and are not listed here."""
    return [c for c in lib["characters"] if c.get("kind") == "created" and isinstance(c.get("style"), dict)]


def as_profile(c: dict[str, Any]) -> dict[str, Any]:
    """A saved character in the shape the writer and the renderer read (the same keys as cast.PROFILES, plus style, voice and catchphrase)."""
    return {"name": c.get("name", c["id"]), "role": c.get("role", ""), "look": c.get("look", ""), "personality": c.get("personality", ""),
            "speaks": c.get("speech") or "short, clear sentences", "use_for": c.get("use_for") or c.get("role", ""),
            "emotions": tuple(c.get("emotions") or ("neutral", "happy", "excited", "think")), "poses": ("idle", "present", "point_up"),
            "voice_tone": tuple(c.get("voice_tone") or ("warm",)), "voice": c.get("voice", ""), "catchphrase": c.get("catchphrase", ""),
            "expressions": c.get("expressions", ""), "relations": c.get("relations", ""), "style": c.get("style")}


def register(lib: dict[str, Any]) -> list[str]:
    """Makes every saved, drawable character known to the writer and the renderer for this run. Returns their ids."""
    cast.register_custom({c["id"]: as_profile(c) for c in usable(lib)})
    return list(cast.CUSTOM)


def _touch(rec: dict[str, Any], day: str, topic: str) -> None:
    rec["appearances"] = int(rec.get("appearances") or 0) + 1
    rec["last_used"] = day
    topics = [t for t in rec.get("topics", []) if isinstance(t, str)]
    t = _clean(topic, 70)
    if t and t not in topics:
        topics.append(t)
    rec["topics"] = topics[-6:]


# ------------------------------------------------------------------ created characters (normal Shorts)
def clean_created(raw: Any, taken: set[str], day: str) -> dict[str, Any] | None:
    """One model-built character -> a library record, or None when it is unusable (no name, not Latin, a franchise name, a taken id, too thin a look)."""
    if not isinstance(raw, dict):
        return None
    name = _latin(raw.get("name"), 24)
    if not name or _is_franchise(name, name_only=True) or _is_franchise(_clean(raw.get("role"), 160)):
        return None
    cid = _slug(raw.get("id") or name)
    if not cid or cid in taken or cid in cast.CHARACTERS or cid in GENERIC_IDS:
        return None
    appearance = story_bible.clean_appearance({k: _latin(v, 120) for k, v in (raw.get("appearance") if isinstance(raw.get("appearance"), dict) else {}).items()})
    look = story_bible.compose_look(appearance) if len(appearance) >= 3 else _latin(raw.get("look"), 400)
    if len(look) < 25 or _is_franchise(look):
        return None
    role, personality = _latin(raw.get("role"), 200), _latin(raw.get("personality"), 200)
    if not role or not personality:
        return None
    avatar = str(raw.get("avatar", "")).strip().lower()
    avatar = avatar if avatar in AVATARS else "spark"
    tones = [t for t in (str(x).strip().lower() for x in (raw.get("voice_tone") if isinstance(raw.get("voice_tone"), list) else [])) if t in voiceover.TONES][:3] or ["warm"]
    emotions = [e for e in (str(x).strip().lower() for x in (raw.get("emotions") if isinstance(raw.get("emotions"), list) else [])) if e in cast.EMOTIONS][:4] or ["neutral", "happy", "excited", "think"]
    return {
        "id": cid, "name": name, "hindi": _clean(raw.get("hindi"), 40), "kind": "created", "role": role, "personality": personality,
        "speech": _latin(raw.get("speech"), 200) or "short, clear sentences", "voice": _latin(raw.get("voice"), 90) or "clear and friendly", "voice_tone": tones,
        "expressions": _latin(raw.get("expressions"), 200), "relations": _latin(raw.get("relations"), 200), "catchphrase": _latin(raw.get("catchphrase"), 60),
        "use_for": _latin(raw.get("use_for"), 140) or role, "emotions": emotions, "avatar": avatar, "appearance": appearance, "look": look,
        "style": clean_style(raw.get("style"), avatar, cid, " ".join([look, role, personality])), "first_seen": day, "last_used": day, "appearances": 0, "topics": [],
    }


def roster(lib: dict[str, Any]) -> str:
    """The saved cast as a prompt block: the four mascots, then the library's created characters (most used first)."""
    lines = [f"- {k}: {p['name']}, {p['role']}" for k, p in cast.PROFILES.items()]
    for c in sorted(usable(lib), key=lambda c: -int(c.get("appearances") or 0)):
        lines.append(f"- {c['id']}: {c['name']}, {c['role']} (personality: {c['personality'][:80]}; seen in {int(c.get('appearances') or 0)} Short(s))")
    return "\n".join(lines)


def make_cast(*, topic: str, angle: str, niche_config: dict[str, Any], lib: dict[str, Any], day: str, plan_entry: dict[str, Any] | None = None, brief: dict[str, Any] | None = None,
              api_key: str | None = None, max_new: int = MAX_NEW_PER_SHORT, channel: str = "HeroVerse") -> dict[str, Any]:
    """The casting call for one normal Short. Returns {"ids": [...], "jobs": {id: job}, "new": [records]}; an empty plan on any failure (the built-in cast is then used).
    The new records are NOT saved here: the caller adds them with `add_created` and saves the library."""
    empty: dict[str, Any] = {"ids": [], "jobs": {}, "new": []}
    points = ""
    if brief and brief.get("key_points"):
        points = "Points to teach: " + " | ".join(str(p) for p in brief["key_points"][:6]) + "\n"
    prompt = CAST_PROMPT.format(channel=channel, audience=niche_config.get("audience", ""), theme=(plan_entry or {}).get("theme", "General"), topic=topic, angle=angle, points=points,
                                roster=roster(lib), max_cast=MAX_CAST, max_new=max(0, int(max_new)), tones=", ".join(voiceover.TONES), avatars=", ".join(AVATARS),
                                hair_styles="|".join(HAIR_STYLES), emblems="|".join(EMBLEMS), eyes="|".join(EYES), beards="|".join(BEARDS), headgear="|".join(HEADGEAR), outfits="|".join(OUTFITS), ages="|".join(AGES), builds="|".join(BUILDS), accessories="|".join(ACCESSORIES), marks="|".join(MARKS))
    try:
        data = llm.generate_json(prompt, api_key, temperature=0.7)
        return clean_plan(data, lib, day, max_new)
    except Exception as e:  # noqa: BLE001
        print(f"      Character layer skipped ({type(e).__name__}: {str(e)[:120]})")
        return empty


def clean_plan(data: Any, lib: dict[str, Any], day: str, max_new: int = MAX_NEW_PER_SHORT) -> dict[str, Any]:
    """The casting answer (untrusted) -> a validated plan. Unknown ids are dropped, new characters are cleaned, vee always opens the cast."""
    if not isinstance(data, dict):
        raise ValueError("cast plan is not an object")
    taken = set(cast.CHARACTERS) | {c["id"] for c in lib["characters"]}
    new: list[dict[str, Any]] = []
    for raw in (data.get("new_characters") if isinstance(data.get("new_characters"), list) else [])[: max(0, int(max_new))]:
        rec = clean_created(raw, taken, day)
        if rec:
            taken.add(rec["id"])
            new.append(rec)
    known = set(cast.CHARACTERS) | {c["id"] for c in usable(lib)} | {c["id"] for c in new}
    ids: list[str] = []
    jobs: dict[str, str] = {}
    for item in data.get("cast") if isinstance(data.get("cast"), list) else []:
        item = item if isinstance(item, dict) else {"id": item}
        cid = _slug(item.get("id"))
        if cid in known and cid not in ids:
            ids.append(cid)
            job = _latin(item.get("job"), 140)
            if job:
                jobs[cid] = job
    for rec in new:  # a character that was created for this Short is in it, even if the model forgot to list it
        if rec["id"] not in ids:
            ids.append(rec["id"])
    if "vee" in ids:
        ids.remove("vee")
    ids = ["vee", *ids][:MAX_CAST]
    return {"ids": ids, "jobs": jobs, "new": [r for r in new if r["id"] in ids]}


def add_created(lib: dict[str, Any], records: list[dict[str, Any]]) -> int:
    """Puts new characters into the library (an existing id is never overwritten: a saved character never changes its look). Returns how many were added."""
    have = {c["id"] for c in lib["characters"]}
    added = 0
    for r in records:
        if r["id"] not in have:
            lib["characters"].append(r)
            have.add(r["id"])
            added += 1
    return added


def cast_block(ids: list[str], jobs: dict[str, str]) -> str:
    """The cast plan for the script writer: who is in this Short and what each one does."""
    rows = []
    for cid in ids:
        info = cast.PROFILES.get(cid) or cast.CUSTOM.get(cid) or {}
        extra = f" Catchphrase: {info['catchphrase']}." if info.get("catchphrase") else ""
        rows.append(f"- {cid} ({info.get('name', cid)}): {jobs.get(cid, 'plays their usual role')}.{extra}")
    return "THIS SHORT'S CAST PLAN (chosen by the casting director; use these characters, each in at least one scene, and no one else):\n" + "\n".join(rows)


def remember_use(lib: dict[str, Any], script: dict[str, Any], topic: str, day: str) -> list[str]:
    """After the script is final: counts one more appearance for every saved character that is really on screen. Returns their ids."""
    on_screen = {cid for s in script.get("scenes", []) for cid in ((s.get("cast") or {}).get("character"), (s.get("cast") or {}).get("second"))}
    used = []
    for c in lib["characters"]:
        if c.get("kind") == "created" and c["id"] in on_screen:
            _touch(c, day, topic)
            used.append(c["id"])
    return used


def cast_sheet(lib: dict[str, Any], script: dict[str, Any]) -> list[dict[str, Any]]:
    """Everyone who is on screen in a normal Short (the mascots and the saved characters), as plain records for the script pack (characters.json)."""
    ids: list[str] = []
    for s in script.get("scenes", []):
        c = s.get("cast") or {}
        for cid in (c.get("character"), c.get("second")):
            if cid and cid not in ids:
                ids.append(cid)
    out: list[dict[str, Any]] = []
    for cid in ids:
        if cid in cast.PROFILES:
            p = cast.PROFILES[cid]
            out.append({"id": cid, "name": p["name"], "kind": "mascot", "role": p["role"], "personality": p["personality"], "speech": p["speaks"], "look": p["look"]})
            continue
        rec = find(lib, cid)
        if rec:
            out.append({k: rec[k] for k in ("id", "name", "hindi", "kind", "role", "personality", "speech", "voice", "expressions", "relations", "catchphrase", "look", "appearance") if rec.get(k)})
    return out


def used_records(lib: dict[str, Any], script: dict[str, Any]) -> list[dict[str, Any]]:
    on_screen = {(s.get("cast") or {}).get("character") for s in script.get("scenes", [])}
    return [c for c in lib["characters"] if c["id"] in on_screen]


# ------------------------------------------------------------------ story characters
def _story_key_ok(c: dict[str, Any]) -> bool:
    return bool(c.get("id")) and c["id"] not in GENERIC_IDS and len(str(c.get("name", ""))) >= 3 and c["id"] not in cast.CHARACTERS


def _match(lib: dict[str, Any], c: dict[str, Any]) -> dict[str, Any] | None:
    for key in (c.get("id"), c.get("name")):
        rec = find(lib, key)
        if rec and rec.get("kind") == "story":
            return rec
    return None


def known_for_story(lib: dict[str, Any], plan_entry: dict[str, Any] | None, limit: int = 14) -> str:
    """The saved story characters as a prompt block for the bible writer (same tradition first, then the most used), '' when there are none."""
    theme = str((plan_entry or {}).get("story_theme", "")).lower()
    people = [c for c in lib["characters"] if c.get("kind") == "story"]
    people.sort(key=lambda c: (str(c.get("tradition", "")).lower() != theme, -int(c.get("appearances") or 0)))
    lines = [f"- id \"{c['id']}\": {c['name']}" + (f" ({c['hindi']})" if c.get("hindi") else "") + f", {c.get('role', '')[:110]}. Personality: {c.get('personality', '')[:90]}." for c in people[:limit]]
    if not lines:
        return ""
    return ("CHANNEL CHARACTER LIBRARY (these people appeared in earlier Shorts and viewers know their faces). If one of them belongs in this story, use the SAME \"id\" and \"name\", keep their "
            "personality and way of speaking, and write only their \"role\" and \"relations\" for THIS story. Still write their appearance in full: the system replaces it with their saved look, "
            "so they look identical in every story.\n" + "\n".join(lines) + "\n")


def apply_to_bible(bible: dict[str, Any], lib: dict[str, Any]) -> list[str]:
    """A story person who is already in the library gets the saved id, look, personality and speech back (the library wins: a face must never drift between stories).
    Returns the names that were restored."""
    restored, seen = [], set()
    for c in bible.get("characters", []):
        rec = _match(lib, c)
        if not rec or rec["id"] in seen or not rec.get("look"):
            continue
        seen.add(rec["id"])
        old_id = c.get("id")
        c["id"] = rec["id"]
        c["look"], c["appearance"] = rec["look"], dict(rec.get("appearance") or {})
        for k in ("hindi", "personality", "speech", "expressions"):
            if rec.get(k):
                c[k] = rec[k]
        if old_id and old_id != rec["id"]:  # the bible matched them by name under another id: scenes and sheets must use the saved id
            for s in bible.get("scenes", []) if isinstance(bible.get("scenes"), list) else []:
                if isinstance(s.get("characters"), list):
                    s["characters"] = [rec["id"] if x == old_id else x for x in s["characters"]]
        restored.append(c["name"])
    return restored


def remember_bible(lib: dict[str, Any], bible: dict[str, Any], day: str, topic: str) -> dict[str, int]:
    """Saves every person of a story bible (new ones are added with their fixed look; known ones get one more appearance). Returns {"new": n, "seen": m}."""
    counts = {"new": 0, "seen": 0}
    for c in bible.get("characters", []):
        if not _story_key_ok(c) or not c.get("look"):
            continue
        rec = _match(lib, c)
        if rec:
            _touch(rec, day, topic)
            counts["seen"] += 1
            continue
        rec = {"id": c["id"], "name": c["name"], "hindi": c.get("hindi", ""), "kind": "story", "role": c.get("role", ""), "personality": c.get("personality", ""), "speech": c.get("speech", ""),
               "expressions": c.get("expressions", ""), "relations": c.get("relations", ""), "appearance": dict(c.get("appearance") or {}), "look": c["look"],
               "tradition": bible.get("theme_key") or bible.get("source", ""), "first_seen": day, "last_used": day, "appearances": 0, "topics": []}
        _touch(rec, day, topic)
        lib["characters"].append(rec)
        counts["new"] += 1
    return counts


# ------------------------------------------------------------------ reference pictures of story characters (data/characters/<id>.jpg)
def sheet_path(data_dir: Path, cid: str) -> Path:
    return data_dir / SHEET_DIR / f"{_slug(cid, 'x')}.jpg"


def shareable_ids(bible: dict[str, Any]) -> set[str]:
    """The ids of a bible whose reference picture may be shared between stories (a named person, not 'the king')."""
    return {c["id"] for c in bible.get("characters", []) if _story_key_ok(c) and c.get("look")}


def prune_sheets(data_dir: Path, lib: dict[str, Any], cap: int = MAX_LIBRARY_SHEETS) -> int:
    """Deletes reference pictures of people who left the library, and the oldest ones beyond `cap`. Returns how many files were removed."""
    folder = data_dir / SHEET_DIR
    if not folder.is_dir():
        return 0
    keep = {c["id"]: _recent(c) for c in lib["characters"] if c.get("kind") == "story"}
    files = sorted(folder.glob("*.jpg"), key=lambda p: keep.get(p.stem, ("", 0)), reverse=True)
    removed = 0
    for i, f in enumerate(files):
        if f.stem not in keep or i >= cap:
            try:
                f.unlink()
                removed += 1
            except OSError:
                pass
    return removed


# ------------------------------------------------------------------ for people: what is saved
def summary(lib: dict[str, Any]) -> str:
    rows = [f"Saved characters: {len(lib['characters'])} ({len(usable(lib))} created, {sum(1 for c in lib['characters'] if c.get('kind') == 'story')} from stories)", ""]
    for c in sorted(lib["characters"], key=_recent, reverse=True):
        rows.append(f"[{c.get('kind', '?')}] {c['id']} | {c.get('name', '')} | seen {int(c.get('appearances') or 0)}x, last {c.get('last_used', '-')} | {str(c.get('role', ''))[:90]}")
    return "\n".join(rows)


if __name__ == "__main__":  # python -m engine.characters  -> prints what is saved
    import sys

    print(summary(load(path_in(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data"))))
