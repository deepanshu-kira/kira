"""Picks the next video topic, following today's theme from config/weekly_plan.json and avoiding repeats."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import llm

PROMPT_TEMPLATE = """You are a YouTube Shorts topic strategist for a channel about: {description}
Audience: {audience}
Tone: {tone}
Today's series: {theme}
Format for today: {format_hint}

Pick ONE specific, narrow topic for the next 45-60 second short. Favor topics
that are concrete and visual (a trick, a comparison, a "gotcha", a before/after),
not vague ("intro to X"). Avoid anything in this list of already-covered topics
(and near-duplicates of them):

{recent_topics}

Pick from or stay close to these topic pools, but make it SPECIFIC (not the pool name itself):
{topic_pools}

Only pick things you are sure are factually correct and still true today.

Respond with ONLY a JSON object, no markdown fences, no commentary:
{{
  "topic": "a specific, narrow topic in <= 12 words",
  "angle": "the specific hook/angle for this video in one sentence",
  "pool": "which topic pool this came from"
}}
"""


def pick_topic(*, niche_config: dict[str, Any], recent_topics: list[str], api_key: str | None = None, plan_entry: dict[str, Any] | None = None) -> dict[str, str]:
    plan_entry = plan_entry or {}
    pools = plan_entry.get("pools") or niche_config["topic_pools"]
    prompt = PROMPT_TEMPLATE.format(
        description=niche_config["description"],
        audience=niche_config["audience"],
        tone=niche_config["tone"],
        theme=plan_entry.get("theme", "General"),
        format_hint=plan_entry.get("format_hint", "any concrete, visual tip"),
        recent_topics="\n".join(f"- {t}" for t in recent_topics) or "(none yet)",
        topic_pools="\n".join(f"- {p}" for p in pools),
    )
    data = llm.generate_json(prompt, api_key)
    for field in ("topic", "angle", "pool"):
        if not isinstance(data.get(field), str) or not data[field].strip():
            raise ValueError(f"Gemini topic response missing `{field}`: {data!r}")
    return {k: str(data[k]).strip() for k in ("topic", "angle", "pool")}


def load_niche_config(niche: str, config_path: Path) -> dict[str, Any]:
    niches = json.loads(config_path.read_text(encoding="utf-8"))
    if niche not in niches:
        raise KeyError(f"Unknown niche `{niche}`. Known: {list(niches)}")
    return niches[niche]
