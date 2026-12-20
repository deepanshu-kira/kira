"""Talks to KIRA's Worker (plan + register) and to Telegram (only to get a file id for each file; sent silently to Boss's own chat)."""

from __future__ import annotations

import json
import os
import uuid
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

UA = "KIRA-pipeline/1.0"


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
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def plan(manual: str | None = None) -> dict:
    """manual = "photo" or "reel": Boss's own dashboard click. KIRA answers with ONE brief (its topic comes from KIRA's record, not from here)."""
    return _call("GET", "/ingest/igmedia/plan" + (f"?manual={manual}" if manual in ("photo", "reel") else ""))


def register(kind: str, tg: dict, note: str, manual: bool = False) -> dict:
    body = {"kind": kind, "file_id": tg["file_id"], "unique_id": tg["unique_id"], "thumb": tg.get("thumb", ""), "size": tg.get("size", 0), "note": note}
    if manual:
        body["manual"] = True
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
    with urllib.request.urlopen(req, timeout=180) as r:
        res = json.loads(r.read().decode())
    if not res.get("ok"):
        raise RuntimeError(f"telegram refused the file: {str(res)[:160]}")
    m = res["result"]
    if photo:
        p = m["photo"][-1]
        return {"file_id": p["file_id"], "unique_id": p["file_unique_id"], "size": p.get("file_size", 0)}
    v = m["video"]
    return {"file_id": v["file_id"], "unique_id": v["file_unique_id"], "size": v.get("file_size", 0), "thumb": (v.get("thumbnail") or v.get("thumb") or {}).get("file_id", "")}
