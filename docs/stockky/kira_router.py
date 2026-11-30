"""
KIRA read-only router for Stockky  --  PROPOSAL / TEMPLATE, NOT TESTED AGAINST YOUR REPO.

I have not seen Stockky's code. The auth, rate limit, GET-only shape and `as_of` rules below are
complete; the five `_load_*` functions are TODO stubs you (or a coding agent that can read the repo)
must wire to Stockky's EXISTING read functions. Rules:
  * GET only. No order / arm / close / approve route. No writes to trading tables.
  * Open the DB read-only (e.g. SQLite `file:...?mode=ro`, or a Postgres role with SELECT only).
  * Never import or call anything that places, modifies or closes orders.
  * Put this in its OWN file and add one bullet to CHANGELOG.md (see INSTALL.md).
"""
import hmac
import os
import time
from collections import deque
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query

router = APIRouter(prefix="/kira", tags=["kira-readonly"])

_RATE_LIMIT = 30          # requests per minute (also add nginx limit_req)
_hits: deque = deque()


def _auth(x_kira_key: str = Header(default="")) -> None:
    expected = os.environ.get("KIRA_READ_KEY", "")
    if len(expected) < 32:
        raise HTTPException(status_code=503, detail="KIRA_READ_KEY not configured")
    if not hmac.compare_digest(x_kira_key.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="unauthorized")
    now = time.monotonic()
    while _hits and now - _hits[0] > 60:
        _hits.popleft()
    if len(_hits) >= _RATE_LIMIT:
        raise HTTPException(status_code=429, detail="slow down")
    _hits.append(now)


def _as_of() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---- TODO: wire these to Stockky's existing READ functions --------------------------------
def _load_portfolio() -> dict:
    """Return {"positions":[{"symbol","qty","avg_price","ltp","pnl"}], "total_pnl": float, "mode": "REAL"}"""
    raise NotImplementedError


def _load_quote(symbol: str) -> dict:
    """Return {"symbol","ltp","change_pct","age_sec"}"""
    raise NotImplementedError


def _load_watchlist() -> list:
    raise NotImplementedError


def _load_signals(since: str) -> list:
    """Return recent signals/alerts after ISO time `since` (read from the existing alerts store)."""
    raise NotImplementedError
# -------------------------------------------------------------------------------------------


def _wrap(fn, *a):
    try:
        data = fn(*a)
    except NotImplementedError:
        raise HTTPException(status_code=501, detail="not wired yet")
    return data


@router.get("/health", dependencies=[Depends(_auth)])
def health():
    return {"ok": True, "as_of": _as_of()}


@router.get("/portfolio", dependencies=[Depends(_auth)])
def portfolio():
    return {**_wrap(_load_portfolio), "as_of": _as_of()}


@router.get("/quote", dependencies=[Depends(_auth)])
def quote(symbol: str = Query(..., pattern=r"^[A-Z0-9&_-]{1,20}$")):
    return {**_wrap(_load_quote, symbol), "as_of": _as_of()}


@router.get("/watchlist", dependencies=[Depends(_auth)])
def watchlist():
    return {"symbols": _wrap(_load_watchlist), "as_of": _as_of()}


@router.get("/signals", dependencies=[Depends(_auth)])
def signals(since: str = Query("", max_length=40)):
    return {"signals": _wrap(_load_signals, since), "as_of": _as_of()}
