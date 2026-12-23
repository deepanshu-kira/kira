"""Is this reel the same as one already made? Plain code on the reel's note. Keep in step with src/instagram/unique.ts."""

from __future__ import annotations

import unicodedata

SIMILAR = 0.6
MIN_WORDS = 5
STOP = set("a an the and or of for to in on with is are be this that how why what your you our ka ke ki ko se mein me par aur ya hai hain ho kya kaise kyun apna apne apni ek ye yeh wo reel video post scaleara batata batati dikhata dikhati sikhata".split())


def words(text: str) -> set[str]:
    t = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in str(text or "").lower())
    return {w for w in t.split() if len(w) > 1 and w not in STOP}


def same_idea(a: str, b: str) -> bool:
    x, y = words(a), words(b)
    if len(x) < MIN_WORDS or len(y) < MIN_WORDS:
        return False
    return len(x & y) / len(x | y) >= SIMILAR


def is_repeat(note: str, used: list[str]) -> bool:
    return any(same_idea(note, u) for u in used)
