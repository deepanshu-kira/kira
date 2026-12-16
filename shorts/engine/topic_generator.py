"""Picks the next video topic, following today's theme from config/weekly_plan.json and avoiding repeats."""

from __future__ import annotations

import json
import random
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

{rules}
{trend_block}
Respond with ONLY a JSON object, no markdown fences, no commentary:
{{
  "topic": "a specific, narrow topic in <= 12 words",
  "angle": "the specific hook/angle for this video in one sentence",
  "pool": "which topic pool this came from"
}}
"""


TREND_PROMPT = """Today is {today}. List what is genuinely trending RIGHT NOW (last 7 days) for a YouTube Shorts channel about: {description}
Focus for today's series "{theme}": {pools}
Use Google Search. Give 5 short bullet lines, each: the topic, and in a few words why fans are talking about it.
Only things that really happened or are really being discussed; no guesses. No intro, no outro."""


def scout_trends(*, niche_config: dict[str, Any], plan_entry: dict[str, Any], api_key: str | None) -> str:
    """Asks Gemini (with live Google Search) what is trending now. Any failure returns "" so the Short is still made from the pools."""
    if not niche_config.get("trend_search"):
        return ""
    from datetime import datetime, timezone

    pools = "; ".join(plan_entry.get("pools") or niche_config["topic_pools"])
    if plan_entry.get("trend_focus") and plan_entry.get("focus_areas"):  # extra trending Shorts rotate the angle so each one differs
        pools = random.choice(plan_entry["focus_areas"])
    prompt = TREND_PROMPT.format(today=datetime.now(timezone.utc).strftime("%Y-%m-%d"), description=niche_config["description"],
                                 theme=plan_entry.get("theme", "General"), pools=pools)
    try:
        text = llm.generate_text(prompt, api_key, search=True, temperature=0.3, retries=1, timeout=60)
    except Exception as e:  # noqa: BLE001
        print(f"    trend search skipped ({type(e).__name__})")
        return ""
    return " ".join(text.split())[:1500] if len(text.strip()) > 20 else ""


def news_trends() -> str:
    """Backup live source when Google Search grounding fails: Google News RSS, last 7 days."""
    import urllib.request
    import xml.etree.ElementTree as ET
    try:
        url = "https://news.google.com/rss/search?q=(Marvel+OR+DC)+superhero+when:7d&hl=en-US&gl=US&ceid=US:en"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"}), timeout=30) as r:
            titles = [i.findtext("title", "") for i in ET.fromstring(r.read()).iter("item")]
        return " | ".join(titles[:15])[:1500]
    except Exception as e:  # noqa: BLE001
        print(f"    news feed skipped ({type(e).__name__})")
        return ""


def pick_topic(*, niche_config: dict[str, Any], recent_topics: list[str], api_key: str | None = None, plan_entry: dict[str, Any] | None = None) -> dict[str, str]:
    plan_entry = plan_entry or {}
    pools = plan_entry.get("pools") or niche_config["topic_pools"]
    trends = scout_trends(niche_config=niche_config, plan_entry=plan_entry, api_key=api_key)
    if not trends and plan_entry.get("trend_focus"):
        trends = news_trends()
    if plan_entry.get("trend_focus"):
        if not trends:  # an on-demand trending Short must never silently fall back to an evergreen topic
            raise RuntimeError("Trending topics nahi mil paye (Gemini Google Search ne jawab nahi diya). Thodi der baad dobara try karo.")
        trend_block = f"Trending right now (live search). You MUST pick your topic FROM this list, the one fans would click most:\n{trends}\n\n"
    else:
        trend_block = (f"Trending right now (from live search; prefer a topic from here that fits today's series, but state only what you are sure of):\n{trends}\n\n" if trends else "")
    prompt = PROMPT_TEMPLATE.format(
        description=niche_config["description"],
        audience=niche_config["audience"],
        tone=niche_config["tone"],
        theme=plan_entry.get("theme", "General"),
        format_hint=plan_entry.get("format_hint", "any concrete, visual tip"),
        recent_topics="\n".join(f"- {t}" for t in recent_topics) or "(none yet)",
        topic_pools="\n".join(f"- {p}" for p in pools),
        rules=niche_config.get("rules", "Only pick things you are sure are factually correct and still true today."),
        trend_block=trend_block,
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
