"""Script quality gate: a strict critic scores the draft; weak drafts are rewritten. The best version wins."""
from __future__ import annotations
import json
from . import llm
from .script_writer import LANGUAGE_RULE, normalize_script

KEYS = ("hook", "clarity", "accuracy", "value")

def critique(script, api_key=None):
    d = llm.generate_json("You are a strict YouTube Shorts editor. Score this script 0-10 for hook, clarity, accuracy, value "
        "(7 good, 9 excellent). Reply ONLY JSON {\"hook\":0,\"clarity\":0,\"accuracy\":0,\"value\":0,\"fixes\":[\"...\"]}\n"
        + json.dumps(script, ensure_ascii=False), api_key, temperature=0.2, prefer_other=True)
    scores = [min(10.0, max(0.0, float(d[k]))) for k in KEYS]
    return round(sum(scores) / len(scores), 1), [str(f)[:150] for f in d.get("fixes", [])][:4]

def improve(script, *, api_key=None, minimum=7.5, rounds=2):
    """Returns (script, score or None, notes). A failure never stops the Short: it still goes to review."""
    try:
        score, fixes = critique(script, api_key)
    except Exception:
        return script, None, "quality check chal nahi paya"
    best = (script, score, fixes)
    for _ in range(rounds):
        if best[1] >= minimum:
            break
        try:
            new = normalize_script(llm.generate_json(LANGUAGE_RULE + "\nRewrite this YouTube Short script applying the fixes. Keep topic, JSON keys and scene types; "
                "narration under 125 words; only correct facts. Reply ONLY the JSON.\nFixes: " + " | ".join(best[2])
                + "\n" + json.dumps(best[0], ensure_ascii=False), api_key))
            score, fixes = critique(new, api_key)
        except Exception:
            break
        if score > best[1]:
            best = (new, score, fixes)
    return best[0], best[1], "" if best[1] >= minimum else "; ".join(best[2])[:300]
