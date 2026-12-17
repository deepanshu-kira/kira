"""Karaoke captions for story Shorts: groups the spoken words into short phrases and keeps each phrase on screen exactly while it is spoken.

Most Shorts are watched with the sound low, and Hindi viewers read Devanagari easily, so the words appear on screen as they are said,
and the word being spoken right now is highlighted. Timings come from the voice engine (real word boundaries from edge-tts, or the
silence-aware estimate from engine/tts.py for Gemini voices).
"""

from __future__ import annotations

from typing import Any

BREAK_AFTER = tuple(",;:!?.\u0964\u2026\u2014")  # , ; : ! ? . danda ellipsis em-dash
MAX_WORDS = 5
MAX_CHARS = 28
HOLD = 0.35  # a phrase stays this long after its last word if nothing follows


def chunk_words(words: list[dict[str, Any]], duration: float) -> list[dict[str, Any]]:
    """[{text,start,end}] -> [{words:[...], start, end}] with no gaps and no overlaps."""
    clean = [w for w in words if str(w.get("text", "")).strip()]
    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    for w in clean:
        cur.append(w)
        text = str(w["text"]).strip()
        chars = sum(len(str(x["text"])) + 1 for x in cur)
        if (text.endswith(BREAK_AFTER) and len(cur) >= 2) or len(cur) >= MAX_WORDS or chars >= MAX_CHARS:
            chunks.append(cur)
            cur = []
    if cur:
        if chunks and len(cur) == 1 and len(chunks[-1]) < MAX_WORDS:  # never leave one lonely word at the end
            chunks[-1].extend(cur)
        else:
            chunks.append(cur)
    out: list[dict[str, Any]] = []
    for i, ch in enumerate(chunks):
        start = max(0.0, float(ch[0]["start"]) - 0.04)
        nxt = float(chunks[i + 1][0]["start"]) - 0.04 if i + 1 < len(chunks) else float(ch[-1]["end"]) + HOLD
        end = min(max(nxt, float(ch[-1]["end"])), max(duration + 0.3, float(ch[-1]["end"])))
        out.append({"words": [{"text": str(w["text"]).strip(), "start": round(float(w["start"]), 3), "end": round(float(w["end"]), 3)} for w in ch], "start": round(start, 3), "end": round(end, 3)})
    for a, b in zip(out, out[1:]):  # no overlap
        a["end"] = round(min(a["end"], b["start"]), 3)
    return out
