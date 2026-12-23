"""Talks to KIRA's Worker (plan + register) and to Telegram (only to get a file id for each file; sent silently to Boss's own chat)."""

from __future__ import annotations

import http.client
import json
import os
import time
import uuid
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

UA = "KIRA-pipeline/1.0"


WAITS = (5, 15, 30, 60)  # seconds before each new try: a dropped connection or a busy server usually clears


def _send(req: urllib.request.Request, timeout: int, what: str) -> dict:
    """urlopen + JSON with retries for network drops, 429 and 5xx. Other HTTP errors (wrong key, too big) fail at once. Never prints the URL (it holds the bot token)."""
    for i in range(len(WAITS) + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            if not (e.code == 429 or e.code >= 500) or i == len(WAITS):
                raise
            why = f"HTTP {e.code}"
        except (OSError, http.client.HTTPException) as e:  # URLError, connection reset, timeout, half a response
            if i == len(WAITS):
                raise
            why = type(e).__name__
        print(f"{what}: {why}; try {i + 2} of {len(WAITS) + 1} in {WAITS[i]}s")
        time.sleep(WAITS[i])
    raise AssertionError("unreachable")


def _base() -> str:
    raw = os.environ.get("KIRA_URL", "").strip()
    if not raw:
        return ""
    p = urlsplit(raw if "://" in raw else "https://" + raw)
    return f"{p.scheme}://{p.netloc}"


def _call(method: str, path: str, body: dict | None = None) -> dict:
    base, key = _base(), os.environ.get("INGEST_KEY", "")
    if not base or not key:
        raise RuntimeError("KIRA_URL and INGEST_KEY secrets are needed")
    req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={"content-type": "application/json", "x-ingest-key": key, "user-agent": UA})
    return _send(req, 30, "KIRA")


def plan(manual: str | None = None) -> dict:
    """manual = "photo" or "reel": Boss's own dashboard click. KIRA answers with ONE brief (its topic comes from KIRA's record, not from here)."""
    return _call("GET", "/ingest/igmedia/plan" + (f"?manual={manual}" if manual in ("photo", "reel") else ""))


def register(kind: str, tg: dict, note: str, manual: bool = False, cover: bool = False) -> dict:
    body = {"kind": kind, "file_id": tg["file_id"], "unique_id": tg["unique_id"], "thumb": tg.get("thumb", ""), "size": tg.get("size", 0), "note": note}
    if manual:
        body["manual"] = True
    if cover:
        body["cover"] = True  # the video opens with a designed cover frame, so KIRA leaves Instagram's default (first frame)
    return _call("POST", "/ingest/igmedia", body)


def _multipart(fields: dict[str, str], file_field: str, path: Path, mime: str) -> tuple[bytes, str]:
    b = uuid.uuid4().hex
    out = b""
    for k, v in fields.items():
        out += f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    out += f'--{b}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{path.name}"\r\nContent-Type: {mime}\r\n\r\n'.encode() + path.read_bytes() + f"\r\n--{b}--\r\n".encode()
    return out, f"multipart/form-data; boundary={b}"


def to_telegram(kind: str, path: Path) -> dict:
    """Sends the file to Boss's chat (no sound) and returns the file id the Worker needs. Raises if it cannot."""
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("OWNER_CHAT_ID")
    if not token or not chat:
        raise RuntimeError("TELEGRAM_BOT_TOKEN and OWNER_CHAT_ID secrets are needed (the file is stored in your Telegram chat)")
    photo = kind == "image"
    fields = {"chat_id": chat, "disable_notification": "true", "caption": "Instagram stock (auto)"}
    if not photo:
        fields["supports_streaming"] = "true"
    data, ctype = _multipart(fields, "photo" if photo else "video", path, "image/jpeg" if photo else "video/mp4")
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{'sendPhoto' if photo else 'sendVideo'}", data=data, headers={"content-type": ctype}, method="POST")
    res = _send(req, 180, "Telegram upload")
    if not res.get("ok"):
        raise RuntimeError(f"telegram refused the file: {str(res)[:160]}")
    m = res["result"]
    if photo:
        p = m["photo"][-1]
        return {"file_id": p["file_id"], "unique_id": p["file_unique_id"], "size": p.get("file_size", 0)}
    v = m["video"]
    return {"file_id": v["file_id"], "unique_id": v["file_unique_id"], "size": v.get("file_size", 0), "thumb": (v.get("thumbnail") or v.get("thumb") or {}).get("file_id", "")}
