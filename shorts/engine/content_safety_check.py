"""Automated (non-human) pre-publish policy check.

Since this pipeline publishes with zero human review, this is the one
safety net standing between a bad script and a live upload. It is
deliberately conservative: any flagged concern blocks the public upload
(the video is still uploaded as `private` so nothing is lost, just not
published) rather than trying to auto-fix and republish.
"""

from __future__ import annotations

from . import llm

PROMPT_TEMPLATE = """You are a conservative pre-publish safety reviewer for a YouTube Short.
Review this script for anything that could get the video flagged, demonetized,
or struck by YouTube, BEFORE it goes live with zero human review.

Title: {title}
Description: {description}
Full narration (all scenes, in order):
{narration}

Check specifically for:
1. Copyright: does it quote song lyrics, read out copyrighted text verbatim,
   or claim ownership of someone else's work?
2. Misinformation: medical, financial, or safety claims stated as fact that
   are false, unverifiable, or could cause real harm if wrong.
3. Impersonation or defamation of a real, named person or company.
4. Spam/clickbait patterns that misrepresent the content (title promises
   something the video doesn't deliver).
5. Fan theories, rumors or leaks presented as confirmed facts (theories must be clearly labelled as theories), or lines copied from films/comics.
6. Anything else that plausibly violates YouTube's Community Guidelines.

Respond with ONLY a JSON object, no markdown fences, no commentary:
{{
  "safe": true or false,
  "concerns": ["short description of each concern found, empty list if none"],
  "reasoning": "one sentence explaining the verdict"
}}
"""


def check_script_safety(
    *, title: str, description: str, scenes: list[dict], api_key: str | None = None
) -> dict:
    narration = "\n".join(f"- {s['narration']}" for s in scenes)
    prompt = PROMPT_TEMPLATE.format(title=title, description=description, narration=narration)
    try:
        data = llm.generate_json(prompt, api_key, temperature=0.2)
        for field in ("safe", "concerns", "reasoning"):
            if field not in data:
                raise ValueError(f"missing `{field}`")
    except Exception as e:  # fail CLOSED: an unreviewed video must never go public
        return {"safe": False, "concerns": ["safety check could not run"], "reasoning": f"{type(e).__name__}: {str(e)[:150]}"}
    data["safe"] = data["safe"] is True
    if not isinstance(data.get("concerns"), list):
        data["concerns"] = [str(data["concerns"])]
    return data
