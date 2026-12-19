"""Script quality gate: a strict critic scores the draft; weak drafts are rewritten. The best version wins.

Two rubrics: the facts rubric for normal Shorts (hook, clarity, accuracy, value, retention, voice, visuals) and the story rubric
(hook, story flow, emotion, fidelity to the tradition, picture sync, characters, voiceover) for story Shorts.
For normal Shorts the model's score is blended with the offline lint (engine/script_lint.py), which catches what a model tends to let through:
a long hook, digits in the voiceover, directions that leaked into the spoken words, no call to action.
"""
from __future__ import annotations
import json
from typing import Any

from . import llm, script_lint
from .script_writer import cast_rule, DELIVERY_RULE, LANGUAGE_RULE, SCENE_RULE, STYLE_RULES, VOICEOVER_RULE, normalize_script, to_writer_shape

KEYS = ("hook", "clarity", "accuracy", "value", "retention", "voice", "visuals")
STORY_KEYS = ("hook", "story_flow", "emotion", "fidelity", "sync", "characters", "voiceover")

STORY_CRITIC = """You are a strict editor of Hindi story YouTube Shorts. Score this script 0-10 for each of:
- hook: does scene 1 stop a thumb in 3 seconds (inside the drama or a gripping question, not a slow intro)?
- story_flow: for a viewer who knows nothing: is every person introduced, does it make sense, is it complete for this part ({part_info}), does the ending land?
- emotion: vivid, engaging, rhythm of short speakable lines, real feeling, no filler?
- fidelity: true to the tradition ({source}), nothing invented, respectful to every faith?
- sync: does each scene's picture show exactly the moment its voiceover describes, in the right place?
- characters: does each scene show the right characters, acting and feeling what the voiceover says, matching their profile in the bible (personality, expressions) and staying consistent from scene to scene?
- voiceover: is every voiceover pure spoken Hindi for ONE narrator (no directions, labels, picture notes or digits), natural to say aloud, with delivery notes that fit the moment?
(7 good, 9 excellent). Reply ONLY JSON {{"hook":0,"story_flow":0,"emotion":0,"fidelity":0,"sync":0,"characters":0,"voiceover":0,"fixes":["concrete fix 1","..."]}}
BIBLE CHARACTERS: {characters}
SCRIPT:
{script}"""

FACTS_CRITIC = """You are a strict editor of Hindi YouTube Shorts for fans. Score this script 0-10 for each of:
- hook: does scene 1 stop a thumb in 3 seconds (a surprising claim, an unanswerable question or a missed detail, naming the thing at once; no greeting, no slow intro)?
- clarity: can a viewer who knows nothing follow it, one new idea per scene?
- accuracy: every fact certain; theories and rumours labelled as theories; nothing invented?
- value: does the viewer learn or feel something they will repeat to a friend?
- retention: is a loop opened in scene 1 and paid off near the end, does every scene pull into the next, no filler or repeats?
- voice: is each voiceover only spoken words that sound like a young Indian friend (short sentences, everyday Hindi, numbers as words) rather than a textbook, with nothing that is not spoken mixed in?
- visuals: does each scene's character, action, emotion and picture brief match exactly what its voiceover says, with the right character for the line and variety from scene to scene?
(7 good, 9 excellent). Reply ONLY JSON {"hook":0,"clarity":0,"accuracy":0,"value":0,"retention":0,"voice":0,"visuals":0,"fixes":["concrete fix 1","..."]}
SCRIPT:
"""


def _story_view(script: dict[str, Any]) -> str:
    rows = []
    for i, s in enumerate(script["scenes"]):
        row = {"n": i + 1, "voiceover": s["narration"], "image_prompt": s["image_prompt"], "characters": s.get("characters", [])}
        for k in ("delivery", "shot"):
            if s.get(k):
                row[k] = {a: b for a, b in s[k].items() if a != "inferred"} if isinstance(s[k], dict) else s[k]
        rows.append(row)
    return json.dumps(rows, ensure_ascii=False)


def _scores(d: dict[str, Any], keys: tuple[str, ...]) -> list[float]:
    """A critic that forgets one dimension must not kill the check: use what it gave, but never fewer than four scores."""
    out = []
    for k in keys:
        try:
            out.append(min(10.0, max(0.0, float(d[k]))))
        except (KeyError, TypeError, ValueError):
            continue
    if len(out) < 4:
        raise ValueError("critic returned too few scores")
    return out


def critique(script, api_key=None, *, story: dict[str, Any] | None = None):
    if story:
        b, part = story["bible"], story["part"]
        total = int(b["parts_total"])
        info = f"Part {part} of {total}, " + ("must end on a cliffhanger and tell viewers to watch Part 2" if total > 1 and part == 1 else "must resolve everything and give the lesson")
        chars = json.dumps([{k: c.get(k, "") for k in ("id", "name", "role", "personality", "expressions") if c.get(k)} for c in b["characters"]], ensure_ascii=False)
        d = llm.generate_json(STORY_CRITIC.format(part_info=info, source=b.get("source", ""), characters=chars, script=_story_view(script)), api_key, temperature=0.2, prefer_other=True)
        scores = _scores(d, STORY_KEYS)
    else:
        d = llm.generate_json(FACTS_CRITIC + json.dumps(to_writer_shape(script), ensure_ascii=False), api_key, temperature=0.2, prefer_other=True)
        scores = _scores(d, KEYS)
    # one weak dimension is not hidden by strong ones: the score leans toward the lowest
    blended = 0.6 * sum(scores) / len(scores) + 0.4 * min(scores)
    fixes = [str(f)[:150] for f in d.get("fixes", [])][:4] if isinstance(d.get("fixes"), list) else []
    if story:
        return round(blended, 1), fixes
    issues = script_lint.lint(script)  # mechanical checks the model tends to miss
    warns = [i for i in issues if i["level"] == "warn"]
    return round(max(0.0, blended - min(1.5, 0.4 * len(warns))), 1), ([i["msg"][:150] for i in warns][:3] + fixes)[:5]


def improve(script, *, api_key=None, minimum=7.5, rounds=2, story: dict[str, Any] | None = None, cast_plan: dict[str, Any] | None = None):
    """Returns (script, score or None, notes). A failure never stops the Short: it still goes to review.
    `story` = {"bible":..., "part": n, "seconds": s} switches to the story rubric and the story rewriter."""
    try:
        score, fixes = critique(script, api_key, story=story)
    except Exception:
        return script, None, "quality check chal nahi paya"
    best = (script, score, fixes)
    for _ in range(rounds):
        if best[1] >= minimum:
            break
        try:
            if story:
                from .story_script import rewrite_with_fixes

                new = rewrite_with_fixes(best[0], best[2], bible=story["bible"], part=story["part"], seconds=story["seconds"], api_key=api_key)
                new["description"] = new["description"] or best[0]["description"]
                new["tags"] = new["tags"] or best[0]["tags"]
                new["thumb_text"] = new["thumb_text"] or best[0]["thumb_text"]
            else:
                prompt = "\n".join([LANGUAGE_RULE, VOICEOVER_RULE, DELIVERY_RULE, cast_rule(cast_plan), SCENE_RULE, STYLE_RULES,
                                    "Rewrite this YouTube Short script applying the fixes. Keep topic, the layered JSON shape and scene types; whole voiceover under 125 words; only correct facts. Reply ONLY the JSON.",
                                    "Fixes: " + " | ".join(best[2]), json.dumps(to_writer_shape(best[0]), ensure_ascii=False)])
                new = script_lint.autofix(normalize_script(llm.generate_json(prompt, api_key)))[0]
            score, fixes = critique(new, api_key, story=story)
        except Exception:
            break
        if score > best[1]:
            best = (new, score, fixes)
    return best[0], best[1], "" if best[1] >= minimum else "; ".join(best[2])[:300]
