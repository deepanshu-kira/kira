"""Step 2 of a story Short: the picture-by-picture script.

Every scene is written as ONE unit, in separate layers: the VOICEOVER (the spoken Hindi line, nothing else), the DELIVERY (how it is said, never spoken)
and the SHOT (the picture of the same moment: place, light, who does what, how each face looks). Because they come out of the same thought (not separate
calls) they cannot disagree, and because they are separate fields the spoken words never pick up picture notes. Code composes the picture prompt from the shot
and adds the fixed character looks and the fixed place looks, so the same person and the same place are drawn the same way in every scene.
"""

from __future__ import annotations

import json
import re
from typing import Any

from . import llm, voiceover
from .story_bible import word_budget

DEVANAGARI = re.compile("[\u0900-\u097f]")
CAMERAS = ("zoom_in", "zoom_out", "pan_left", "pan_right", "tilt_up", "tilt_down")
MOODS = ("divine", "battle", "sorrow", "mystery", "joy", "suspense", "calm")
DEFAULT_CAMERAS = ("zoom_in", "pan_right", "zoom_out", "pan_left", "tilt_up", "zoom_in")
SHOT_TYPES = {"wide": "Wide establishing shot", "medium": "Medium shot", "close_up": "Close-up on the face", "low_angle": "Low-angle heroic shot",
              "over_shoulder": "Over-the-shoulder shot", "aerial": "High aerial shot"}

PROMPT = """You are a master Hindi storyteller and a film director. Write the script for ONE YouTube Short: {part_label} of the story below.

STORY BIBLE (the facts and the look are fixed; do not change them):
{bible}

{part_brief}

SCENES: write exactly {scenes} scenes. Each scene is one picture on screen while one or two spoken sentences play.
TOTAL voiceover: at most {max_words} words (this is about {seconds} seconds of speech; the video is cut off at that length, so NEVER go over). Each scene {per_scene} words. Count the words before you answer.
Because time is short, spend every word on the story itself: the hook, who is who, the turning point, the ending. No filler, no repeated ideas, no side details. A tight story that is complete beats a long one that gets cut.

VOICEOVER RULES (the spoken words, ONE narrator; this is what makes it engaging):
- The voiceover is ONLY what the voice speaks. Never put into it: brackets or stage directions, speaker labels ("Narrator:", "Ram:"), picture descriptions, on-screen text, digits, emojis, hashtags. Quoted lines of characters stay inside the narrator's sentence ("..." बोले).
- Language: natural spoken Hindi in Devanagari, the way a good storyteller speaks to a room of listeners. Short sentences (6 to 12 words). Simple everyday words, not heavy Sanskrit. Names in Devanagari.
- Scene 1 is the HOOK: its first sentence has 6 to 10 words. Open inside the drama or with a gripping question or a startling fact from the story. Never "namaste doston", never "aaj hum dekhenge", never a slow introduction.
- Build tension scene by scene: want, obstacle, choice, consequence. Use contrast, a pause line, a rhetorical question, one vivid detail per scene.
- It must make complete sense for someone who knows nothing about the story: say who each person is the first time they appear, in a few words, and why the moment matters.
- Facts must follow the tradition. Use your own words. If you are unsure of a detail, leave it out. No invented miracles, no modern slang, no jokes at anyone's faith.
- Text-to-speech reads it: numbers as words, no English words except unavoidable names.
{ending_rule}

DELIVERY RULES (how the voice says each line; never spoken): "tone" one of {tones}; "pace" slow, normal or fast; "pause_after" none, short or long; "emphasis" up to 3 words copied exactly from THAT voiceover.
Direct the voice like an actor: hushed before danger, urgent in battle, soft in sorrow, reverent for the divine, a held pause before the turning point. Never the same tone in every scene.

CHARACTER RULES: write every character the way the bible says. Their quoted lines use their "speech" style, their actions show their "personality", their faces show what their "expressions" says, and
they treat the others as their "relations" says. Each scene's picture must show the characters who are acting or speaking in that voiceover, no more.

SHOT RULES (the picture of each scene: a separate layer from the voiceover, never spoken):
- "shot_type": one of {shot_types}. Vary them: wide to establish a place, close_up for emotional peaks, low_angle for power, over_shoulder for a face-off.
- "location": the id of a bible location when the scene happens there, else "". "time_of_day" and "light": for example dawn, golden hour, moonlit night; soft golden light, harsh red firelight, cold mist.
- "action": ONE frozen cinematic moment that matches THIS scene's voiceover exactly: who does what with their body and props, 15 to 35 words, using the character names from the bible.
  Do NOT describe faces, clothes or ornaments of bible characters (the system adds their fixed look). Only pose, action, surroundings.
- "expressions": {{"character_id": "how that face looks right now, e.g. eyes wet, jaw set"}} for each visible character.
- "props": extra objects or background people not in the bible (optional).
- No text, letters or writing in any picture. Non-graphic: no gore, no blood close-ups.
- "characters": the ids of the bible characters visible in that picture (0 to 3).
- "camera": one of {cameras}. "mood": one of {moods}. "importance": 3 = cannot be cut, 2 = normal, 1 = can be cut if the video runs long (use 1 for at most two middle scenes).

{recap_block}
Respond with ONLY a JSON object, no markdown fences, no commentary:
{{
  "description": "2 to 3 sentence description in simple Hindi (Devanagari) that makes people want to watch; no spoilers of the ending",
  "tags": ["6 to 8 tags, mix of Hindi-in-Latin and English words, no hashtags"],
  "thumb_scene": the scene number (starting at 1) with the most dramatic picture,
  "thumb_text": "2 to 4 words in Hinglish (Latin script) for the thumbnail, high curiosity",
  "scenes": [
    {{"voiceover": "...", "delivery": {{"tone": "reverent", "pace": "slow", "pause_after": "short", "emphasis": ["word"]}},
      "shot": {{"shot_type": "wide", "location": "id or empty", "time_of_day": "dawn", "light": "soft golden light", "action": "...", "expressions": {{"id": "..."}}, "props": ""}},
      "characters": ["id"], "camera": "zoom_in", "mood": "divine", "importance": 2}}
  ]
}}
"""

ENDING_FIRST_OF_TWO = (
    "- This is Part 1 of 2. The LAST scene is a cliffhanger: stop at the exact moment of decision or danger, and end with one question the viewer cannot ignore. "
    "The final narration line must tell them to watch Part 2 (e.g. \"क्या ... ? जानने के लिए कल का भाग दो ज़रूर देखिए।\") in your own words."
)
ENDING_LAST_OF_TWO = (
    "- This is Part 2 of 2. Scene 1 is ONE short line of recap that flows straight into new action (not a long summary), then pay off everything promised. "
    "The LAST scene gives the ending and the lesson in one memorable line; do not add a generic 'like and subscribe' line (the app shows its own end card)."
)
ENDING_SINGLE = (
    "- This is a complete story in one Short. The LAST scene gives the ending and the lesson in one memorable line; "
    "do not add a generic 'like and subscribe' line (the app shows its own end card)."
)


def scenes_for(seconds: float) -> int:
    return max(6, min(11, round(seconds / 5.6)))


def _words(script: dict[str, Any]) -> int:
    return sum(len(s["narration"].split()) for s in script["scenes"])


def per_scene_words(total_words: int, scenes: int) -> str:
    avg = total_words / max(1, scenes)
    return f"about {max(5, int(avg * 0.65))} to {max(8, int(avg * 1.3))}"


def _clean(s: Any, limit: int) -> str:
    return " ".join(str(s or "").split())[:limit]


def _bible_for_prompt(bible: dict[str, Any]) -> str:
    keep = {k: bible.get(k) for k in ("title", "source", "variation_note", "moral", "parts")}
    # looks are added by code; the writer needs to know who is who, how each one acts and speaks, and which places exist
    keep["characters"] = [{k: c.get(k, "") for k in ("id", "name", "hindi", "role", "personality", "speech", "expressions", "relations") if c.get(k)} for c in bible["characters"]]
    if bible.get("locations"):
        keep["locations"] = [{"id": loc["id"], "name": loc["name"]} for loc in bible["locations"]]
    return json.dumps(keep, ensure_ascii=False)


def compose_image_prompt(shot: dict[str, Any], bible: dict[str, Any], ids: list[str]) -> str:
    """The picture prompt, built by code from the scene's shot: shot type, who does what, how each face looks, the place, the light.
    The fixed character looks and the fixed place look are added later (engine/story_art.py), so nothing here describes a face or a costume."""
    names = {c["id"]: c["name"] for c in bible["characters"]}
    places = {loc["id"]: loc["name"] for loc in bible.get("locations", [])}
    parts = [SHOT_TYPES.get(shot.get("shot_type", ""), "Medium shot") + ".", shot.get("action", "").rstrip(".") + "."]
    expr = "; ".join(f"{names[i]}: {e}" for i, e in (shot.get("expressions") or {}).items() if i in names)
    if expr:
        parts.append(f"Expressions: {expr}.")
    where = ", ".join(x for x in (places.get(shot.get("location", ""), ""), shot.get("time_of_day", ""), shot.get("light", "")) if x)
    if where:
        parts.append(f"Setting: {where}.")
    if shot.get("props"):
        parts.append(f"Also in frame: {shot['props'].rstrip('.')}.")
    return " ".join(parts)[:700]


def clean_shot(raw: Any, bible: dict[str, Any]) -> dict[str, Any]:
    """The writer's shot (untrusted) -> known shot type, a real location id, known character ids with short expressions, short English text."""
    raw = raw if isinstance(raw, dict) else {}
    by_key = {c["id"]: c["id"] for c in bible["characters"]}
    by_key.update({c["name"].lower(): c["id"] for c in bible["characters"]})
    st = str(raw.get("shot_type", "")).strip().lower().replace(" ", "_").replace("-", "_")
    loc = str(raw.get("location", "")).strip().lower()
    out: dict[str, Any] = {"shot_type": st if st in SHOT_TYPES else "medium", "location": loc if loc in {x["id"] for x in bible.get("locations", [])} else ""}
    for key, limit in (("time_of_day", 30), ("light", 50), ("action", 260), ("props", 120)):
        v = _clean(raw.get(key), limit)
        if v and not DEVANAGARI.search(v):  # English only: it goes to an image model
            out[key] = v
    ex = {}
    for k, v in (raw.get("expressions") if isinstance(raw.get("expressions"), dict) else {}).items():
        cid, text = by_key.get(str(k).lower()), _clean(v, 60)
        if cid and text and not DEVANAGARI.search(text):
            ex[cid] = text
    if ex:
        out["expressions"] = ex
    return out


def _writer_scene(s: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"voiceover": s["narration"], "delivery": {k: v for k, v in (s.get("delivery") or {}).items() if k != "inferred"}}
    if s.get("shot"):
        out["shot"] = s["shot"]
    else:
        out["image_prompt"] = s["image_prompt"]
    out.update({k: s[k] for k in ("characters", "camera", "mood", "importance")})
    return out


def _dump(script: dict[str, Any]) -> str:
    """The script as the writer's layered JSON shape (thumb_scene is 1-based there)."""
    return json.dumps({"description": script["description"], "tags": script["tags"], "thumb_scene": script["thumb_scene"] + 1, "thumb_text": script["thumb_text"],
                       "scenes": [_writer_scene(s) for s in script["scenes"]]}, ensure_ascii=False)


def part_brief(bible: dict[str, Any], part: int) -> str:
    p = bible["parts"][part - 1]
    lines = [f"THIS PART ({part} of {bible['parts_total']}): {p['summary']}", "Story beats to cover, in order: " + " | ".join(p["beats"]), f"How it ends: {p['ending']}"]
    return "\n".join(lines)


def normalize_script(data: Any, bible: dict[str, Any], *, max_scenes: int = 12) -> dict[str, Any]:
    """Validates the model's JSON (untrusted): fixed keys, strings only, Hindi narration, known characters, known camera and mood."""
    if not isinstance(data, dict):
        raise ValueError("script is not an object")
    scenes_in = data.get("scenes")
    if not isinstance(scenes_in, list) or len(scenes_in) < 5:
        raise ValueError("script needs at least 5 scenes")
    by_key = {c["id"]: c["id"] for c in bible["characters"]}
    by_key.update({c["name"].lower(): c["id"] for c in bible["characters"]})
    scenes: list[dict[str, Any]] = []
    for i, s in enumerate(scenes_in[:max_scenes]):
        if not isinstance(s, dict):
            continue
        spoken = s.get("voiceover") if s.get("voiceover") is not None else s.get("narration")
        narration = _clean(voiceover.strip_directions(spoken), 380)  # spoken words only: a direction, label or picture note that slipped in is dropped
        if not narration:
            continue
        ids = []
        for c in s.get("characters") if isinstance(s.get("characters"), list) else []:
            cid = by_key.get(str(c).lower())
            if cid and cid not in ids:
                ids.append(cid)
        camera = str(s.get("camera", ""))
        mood = str(s.get("mood", ""))
        try:
            importance = max(1, min(3, int(s.get("importance", 2))))
        except (TypeError, ValueError):
            importance = 2
        mood = mood if mood in MOODS else "calm"
        shot = clean_shot(s.get("shot"), bible) if isinstance(s.get("shot"), dict) else {}
        if shot.get("action"):
            for cid in shot.get("expressions", {}):  # a face described in the shot is a face in the picture
                if cid not in ids and len(ids) < 3:
                    ids.append(cid)
            image_prompt = compose_image_prompt(shot, bible, ids)
        else:
            shot, image_prompt = {}, _clean(s.get("image_prompt"), 700)
        scene = {
            "type": "story", "narration": narration, "image_prompt": image_prompt, "characters": ids[:3],
            "camera": camera if camera in CAMERAS else DEFAULT_CAMERAS[i % len(DEFAULT_CAMERAS)], "mood": mood, "importance": importance,
            "delivery": voiceover.clean_delivery(s.get("delivery"), narration, mood),
        }
        if shot:
            scene["shot"] = shot
            scene["location"] = shot.get("location", "")
        scenes.append(scene)
    if len(scenes) < 5:
        raise ValueError(f"only {len(scenes)} usable scenes")
    hindi = sum(1 for s in scenes if DEVANAGARI.search(s["narration"]))
    if hindi < 0.8 * len(scenes):
        raise ValueError("narration is not Hindi in Devanagari")
    if sum(1 for s in scenes if len(s["image_prompt"]) >= 25) < 0.8 * len(scenes):
        raise ValueError("scenes are missing picture prompts")
    scenes[0]["importance"] = scenes[-1]["importance"] = 3
    tags = [_clean(t, 30).lstrip("#") for t in (data.get("tags") if isinstance(data.get("tags"), list) else []) if _clean(t, 30)][:8]
    try:
        thumb = max(1, min(len(scenes), int(data.get("thumb_scene", 2)))) - 1
    except (TypeError, ValueError):
        thumb = min(1, len(scenes) - 1)
    return {"description": _clean(data.get("description"), 700), "tags": tags, "thumb_scene": thumb, "thumb_text": _clean(data.get("thumb_text"), 40), "scenes": scenes}


def _ending_rule(part: int, total: int) -> str:
    return ENDING_SINGLE if total == 1 else ENDING_FIRST_OF_TWO if part == 1 else ENDING_LAST_OF_TWO


def write_part(*, bible: dict[str, Any], part: int, seconds: float, recap: list[dict[str, Any]] | None, api_key: str | None, niche_config: dict[str, Any]) -> dict[str, Any]:
    total = int(bible["parts_total"])
    n = scenes_for(seconds)
    recap_block = ""
    if recap:
        recap_block = "ALREADY SHOWN (viewers saw this yesterday; do not repeat it, build on it):\n" + "\n".join(
            f"- Part {r['part']}: {r['summary']}" + (f" Its last line was: {r['last_line']}" if r.get("last_line") else "") for r in recap) + "\n"
    prompt = PROMPT.format(
        part_label=f"Part {part} of {total}" if total > 1 else "the complete story", bible=_bible_for_prompt(bible), part_brief=part_brief(bible, part), scenes=n,
        max_words=word_budget(seconds, n), seconds=int(seconds), ending_rule=_ending_rule(part, total), cameras=", ".join(CAMERAS), moods=", ".join(MOODS), recap_block=recap_block,
        tones=", ".join(voiceover.TONES), shot_types=", ".join(SHOT_TYPES), per_scene=per_scene_words(word_budget(seconds, n), n),
    )
    if niche_config.get("tune_rules"):  # from KIRA's reach analysis
        prompt += "\nREACH FIXES (from this channel's own numbers, follow them): " + niche_config["tune_rules"]
    last: Exception | None = None
    best: dict[str, Any] | None = None
    limit_words = int(word_budget(seconds, n) * 1.15)
    for i in range(3):
        try:
            draft = normalize_script(llm.generate_json(prompt, api_key, temperature=max(0.4, 0.8 - 0.15 * i)), bible, max_scenes=n + 1)
        except ValueError as e:
            last = e
            continue
        if _words(draft) <= limit_words:
            return draft
        if best is None or _words(draft) < _words(best):  # too long: try again, keep the shortest as the fallback (the pipeline shortens it)
            best = draft
    if best is not None:
        return best
    raise ValueError(f"story script unusable: {last}")


REVIEW = """You are the director and a strict story editor. Improve this Short script. Keep the JSON shape, the scene count ({n}) and the characters.

STORY BIBLE: {bible}
{part_brief}
{ending_rule}

DRAFT:
{draft}

Check and fix, then return the improved JSON:
1. HOOK: scene 1 must stop a thumb in 3 seconds. If it is a slow introduction or generic, rewrite it to open inside the drama or on a startling question.
2. SENSE AND COMPLETENESS: a viewer who knows nothing must understand who everyone is, what they want, what goes wrong and why it matters. No gaps, no jumps. Every beat in this part's list is covered, in order.
3. ENDING: {ending_check}
4. FEELING: add one vivid sensory detail or emotional line where the story is flat; cut filler and repeated ideas; keep sentences short and speakable.
5. SYNC AND SHOTS: each scene's shot must show exactly the moment its voiceover describes (same people, same action, same place). Fix any picture that disagrees with its words. Characters listed must really be in the picture, shot types vary, expressions fit the moment.
6. FACTS: follow the tradition ({source}); remove anything you are not sure of. Each voiceover stays pure spoken Hindi in Devanagari: no directions, labels, picture notes, digits or emojis; those belong in their own layer.
6b. CHARACTERS AND DELIVERY: quoted lines sound like the speaker (see "speech" in the bible), actions fit their personality, delivery tones fit the moment and vary.
7. LENGTH: whole voiceover at most {max_words} words (now {words}).
Respond with ONLY the improved JSON object (same layered keys), no commentary.
"""


def review_part(script: dict[str, Any], *, bible: dict[str, Any], part: int, seconds: float, api_key: str | None) -> tuple[dict[str, Any], bool]:
    """One director's pass. Any failure or a longer result keeps the draft: the review can only help, never block."""
    total = int(bible["parts_total"])
    words = sum(len(s["narration"].split()) for s in script["scenes"])
    n = len(script["scenes"])
    max_words = word_budget(seconds, n)
    check = ("the last scene is a true cliffhanger and tells the viewer to watch Part 2." if total > 1 and part == 1 else
             "scene 1 flows from the previous part in one line, and the last scene gives a satisfying ending and the lesson." if total > 1 else
             "the last scene gives a satisfying ending and the lesson.")
    prompt = REVIEW.format(
        n=n, bible=_bible_for_prompt(bible), part_brief=part_brief(bible, part), ending_rule=_ending_rule(part, total), ending_check=check,
        draft=_dump(script), source=bible.get("source", ""), max_words=max_words, words=words,
    )
    try:
        better = normalize_script(llm.generate_json(prompt, api_key, temperature=0.4), bible, max_scenes=n + 1)
    except Exception as e:  # noqa: BLE001
        print(f"    director pass skipped ({type(e).__name__})")
        return script, False
    new_words = sum(len(s["narration"].split()) for s in better["scenes"])
    if new_words > max_words * 1.12 and new_words >= words:
        return script, False
    better["description"] = better["description"] or script["description"]
    better["tags"] = better["tags"] or script["tags"]
    better["thumb_text"] = better["thumb_text"] or script["thumb_text"]
    return better, True


def rewrite_with_fixes(script: dict[str, Any], fixes: list[str], *, bible: dict[str, Any], part: int, seconds: float, api_key: str | None) -> dict[str, Any]:
    """Used by the quality loop (engine/quality.py): rewrite applying the critic's fixes, same shape and rules."""
    total = int(bible["parts_total"])
    n = len(script["scenes"])
    prompt = (f"Rewrite this Hindi story Short script applying the editor's fixes. Same JSON keys, same {n} scenes, same characters. {_ending_rule(part, total)}\n"
              f"Each voiceover stays pure spoken Hindi in Devanagari (no directions, labels or picture notes), at most {word_budget(seconds, n)} words in total; each shot must show exactly its scene's moment; follow the tradition ({bible.get('source', '')}).\n"
              f"STORY BIBLE: {_bible_for_prompt(bible)}\n{part_brief(bible, part)}\nFixes: " + " | ".join(fixes) + "\nSCRIPT:\n" + _dump(script) + "\nReply ONLY the JSON.")
    data = llm.generate_json(prompt, api_key, temperature=0.5)
    return normalize_script(data, bible, max_scenes=n + 1)


SHORTEN = """You are a strict story editor. This Hindi story Short is TOO LONG: its voiceover must fit {target} words in total, and it is now {words} words. The video is cut off at the limit, so the story must be COMPLETE inside the limit.
Rewrite it shorter, keeping exactly {n} scenes (same order, same characters, same pictures where possible):
- Keep scene 1 a gripping hook and keep every beat of this part, in order, in the fewest words. Cut adjectives, repeated ideas, side details and filler; merge small ideas into one short sentence.
- Keep the ending exactly as the rules say. {ending_rule}
- A viewer who knows nothing must still understand who each person is, what they want and why the moment matters.
- Each voiceover: pure spoken Hindi in Devanagari, no directions, labels, digits or emojis. About {per_scene} words per scene. TOTAL at most {target} words. Count them.
- Each scene's shot must still show exactly the moment its voiceover describes.

STORY BIBLE: {bible}
{part_brief}
SCRIPT:
{draft}
Reply ONLY the JSON object (same layered keys), no commentary."""


def shorten_part(script: dict[str, Any], *, bible: dict[str, Any], part: int, target_words: int, api_key: str | None) -> dict[str, Any]:
    """Rewrites the script so the whole voiceover fits `target_words`, story complete. Raises if the model's answer is unusable or no shorter."""
    total = int(bible["parts_total"])
    n = len(script["scenes"])
    words = _words(script)
    prompt = SHORTEN.format(target=target_words, words=words, n=n, ending_rule=_ending_rule(part, total), per_scene=per_scene_words(target_words, n),
                            bible=_bible_for_prompt(bible), part_brief=part_brief(bible, part), draft=_dump(script))
    new = normalize_script(llm.generate_json(prompt, api_key, temperature=0.3), bible, max_scenes=n + 1)
    if _words(new) >= words:
        raise ValueError(f"shorter rewrite is not shorter ({_words(new)} >= {words} words)")
    new["description"] = new["description"] or script["description"]
    new["tags"] = new["tags"] or script["tags"]
    new["thumb_text"] = new["thumb_text"] or script["thumb_text"]
    return new


# ------------------------------------------------------------------ metadata (title, description, tags)
def build_title(bible: dict[str, Any], part: int) -> str:
    base = re.sub(r"[<>]", "", bible["title"]).strip()  # YouTube rejects < and > in titles
    total = int(bible["parts_total"])
    suffix = f" (Part {part}/{total})" if total > 1 else ""
    return (base[: max(10, 95 - len(suffix))] + suffix)[:100]


def build_description(bible: dict[str, Any], script: dict[str, Any], part: int, *, part1_video_id: str | None = None) -> str:
    total = int(bible["parts_total"])
    head = f"{bible['title_hi']} | {bible['title']}" if bible.get("title_hi") else bible["title"]  # Devanagari + Latin title: found by both kinds of search
    lines = [re.sub(r"[<>]", "", head), script["description"]]
    if total > 1 and part == 1:
        lines.append("भाग 2 कल आएगा। कहानी अधूरी न रह जाए, इसलिए Follow ज़रूर करें।")
        lines.append("Part 2 kal aayega. Follow karo taaki kahani adhoori na rahe.")
    elif total > 1 and part > 1:
        lines.append(f"Part 1 yahan dekho: https://youtu.be/{part1_video_id}" if part1_video_id else "Part 1 hamare channel par pehle aa chuka hai.")
    if part == total and bible.get("moral"):
        lines.append(f"सीख: {bible['moral']}")
    if bible.get("source"):
        lines.append(f"Kahani ka aadhar: {bible['source']}." + (f" {bible['variation_note']}" if bible.get("variation_note") else ""))
    lines.append("Yeh kahani lokpriya granthon aur kathaon par aadharit hai; alag-alag granthon mein antar ho sakta hai. Chitr AI se banaye gaye hain, kahani ko samjhane ke liye.")
    return "\n\n".join(x for x in lines if x)[:4000]


def build_tags(bible: dict[str, Any], script: dict[str, Any], part: int) -> list[str]:
    base = [bible.get("theme", "").replace(" ", ""), "HindiKahani", "IndianStories", "Katha"]
    if int(bible["parts_total"]) > 1:
        base.append(f"Part{part}")
    seen, out = set(), []
    for t in [*script["tags"], *base]:
        t = re.sub(r"[^\w\u0900-\u097f ]", "", t).strip()
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t[:30])
    kept, size = [], 0
    for t in out:  # YouTube allows 500 characters of tags in total
        if size + len(t) + 1 > 450:
            break
        kept.append(t)
        size += len(t) + 1
    return kept[:12]
