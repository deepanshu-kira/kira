"""Script quality gate: a strict critic scores the draft; weak drafts are rewritten. The best version wins.

Two rubrics: the facts rubric for normal Shorts, and the story rubric (hook, story flow, emotion, fidelity to the tradition, picture sync) for story Shorts.
"""
from __future__ import annotations
import json
from typing import Any

from . import llm
from .script_writer import LANGUAGE_RULE, normalize_script

KEYS = ("hook", "clarity", "accuracy", "value")
STORY_KEYS = ("hook", "story_flow", "emotion", "fidelity", "sync")

STORY_CRITIC = """You are a strict editor of Hindi story YouTube Shorts. Score this script 0-10 for each of:
- hook: does scene 1 stop a thumb in 3 seconds (inside the drama or a gripping question, not a slow intro)?
- story_flow: for a viewer who knows nothing: is every person introduced, does it make sense, is it complete for this part ({part_info}), does the ending land?
- emotion: vivid, engaging, rhythm of short speakable lines, real feeling, no filler?
- fidelity: true to the tradition ({source}), nothing invented, respectful to every faith?
- sync: does each scene's image_prompt show exactly the moment its narration describes, with the right characters?
(7 good, 9 excellent). Reply ONLY JSON {{"hook":0,"story_flow":0,"emotion":0,"fidelity":0,"sync":0,"fixes":["concrete fix 1","..."]}}
SCRIPT:
{script}"""


def _story_view(script: dict[str, Any]) -> str:
    return json.dumps([{"n": i + 1, "narration": s["narration"], "image_prompt": s["image_prompt"], "characters": s.get("characters", [])} for i, s in enumerate(script["scenes"])], ensure_ascii=False)


def critique(script, api_key=None, *, story: dict[str, Any] | None = None):
    if story:
        b, part = story["bible"], story["part"]
        total = int(b["parts_total"])
        info = f"Part {part} of {total}, " + ("must end on a cliffhanger and tell viewers to watch Part 2" if total > 1 and part == 1 else "must resolve everything and give the lesson")
        d = llm.generate_json(STORY_CRITIC.format(part_info=info, source=b.get("source", ""), script=_story_view(script)), api_key, temperature=0.2, prefer_other=True)
        keys = STORY_KEYS
    else:
        d = llm.generate_json("You are a strict YouTube Shorts editor. Score this script 0-10 for hook, clarity, accuracy, value "
            "(7 good, 9 excellent). Reply ONLY JSON {\"hook\":0,\"clarity\":0,\"accuracy\":0,\"value\":0,\"fixes\":[\"...\"]}\n"
            + json.dumps(script, ensure_ascii=False), api_key, temperature=0.2, prefer_other=True)
        keys = KEYS
    scores = [min(10.0, max(0.0, float(d[k]))) for k in keys]
    # one weak dimension is not hidden by strong ones: the score leans toward the lowest
    return round(0.6 * sum(scores) / len(scores) + 0.4 * min(scores), 1) if story else round(sum(scores) / len(scores), 1), [str(f)[:150] for f in d.get("fixes", [])][:4]


def improve(script, *, api_key=None, minimum=7.5, rounds=2, story: dict[str, Any] | None = None):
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
                new = normalize_script(llm.generate_json(LANGUAGE_RULE + "\nRewrite this YouTube Short script applying the fixes. Keep topic, JSON keys and scene types; "
                    "narration under 125 words; only correct facts. Reply ONLY the JSON.\nFixes: " + " | ".join(best[2])
                    + "\n" + json.dumps(best[0], ensure_ascii=False), api_key))
            score, fixes = critique(new, api_key, story=story)
        except Exception:
            break
        if score > best[1]:
            best = (new, score, fixes)
    return best[0], best[1], "" if best[1] >= minimum else "; ".join(best[2])[:300]
