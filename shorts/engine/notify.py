"""Optional Telegram report (same bot and chat as Kira). Never raises, never prints secrets."""

from __future__ import annotations

import json
import os
import re
import urllib.request


def clean(text: str) -> str:
    text = re.sub(r"AIza[0-9A-Za-z_\-]{20,}", "[key]", text)
    text = re.sub(r"bot\d{6,}:[0-9A-Za-z_\-]{20,}", "bot[token]", text)
    return text[:900]


def telegram(text: str) -> bool:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("OWNER_CHAT_ID")
    if not token or not chat:
        return False
    try:
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{token}/sendMessage",
            data=json.dumps({"chat_id": chat, "text": clean(text)}).encode(),
            headers={"content-type": "application/json"},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=15).read()
        return True
    except Exception:
        return False
