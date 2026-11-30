"""
Signed push from Stockky to KIRA (a new sink for notification-scheduler)  --  TEMPLATE, NOT TESTED.
Call push_to_kira() wherever watchlist_moves / pattern_alerts currently send the Telegram alert.
KIRA verifies: HMAC-SHA256 over f"{timestamp}.{body}", timestamp within 5 minutes, no replays.
Env on the Stockky side: KIRA_HOOK_URL (https://kira.<sub>.workers.dev/hooks/stock), STOCK_WEBHOOK_SECRET.
"""
import hashlib
import hmac
import json
import os
import time
import urllib.request


def push_to_kira(event: dict) -> bool:
    """event example: {"type":"alert","symbol":"RELIANCE","title":"-3.2% in 10 min","message":"...","as_of":"2026-12-01T09:42:00+05:30"}"""
    url, secret = os.environ.get("KIRA_HOOK_URL"), os.environ.get("STOCK_WEBHOOK_SECRET")
    if not url or not secret:
        return False
    body = json.dumps(event, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    ts = str(int(time.time()))
    sig = hmac.new(secret.encode("utf-8"), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
    req = urllib.request.Request(
        url, data=body, method="POST",
        headers={"content-type": "application/json", "x-kira-timestamp": ts, "x-kira-signature": sig},
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status == 200
    except Exception:
        return False  # never let a KIRA problem break Stockky's own alerting
