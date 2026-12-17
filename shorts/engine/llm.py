"""One shared Gemini client (REST, no SDK) for the topic, script and safety steps.

Adds a model fallback chain (retired model = 404, busy = 429/5xx -> next model), retries with backoff,
JSON mode and tolerant JSON parsing (code fences, text around the object).

Change the chain with GEMINI_MODELS="modelA,modelB". Check names at https://ai.google.dev/gemini-api/docs/models
(the defaults mirror Kira's wrangler.jsonc; they were NOT verified against Google's live list here).
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from typing import Any, Callable

API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_MODELS = "gemini-3.8-flash,gemini-3.1-flash-lite,gemini-3.5-flash-lite,gemini-3.6-flash"
RETRYABLE = {408, 429, 500, 502, 503, 504}


class LLMError(RuntimeError):
    pass


def model_chain() -> list[str]:
    raw = os.environ.get("GEMINI_MODELS") or DEFAULT_MODELS
    return [m.strip() for m in raw.split(",") if m.strip()]


def _post(url: str, body: dict[str, Any], api_key: str, timeout: int) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"content-type": "application/json", "x-goog-api-key": api_key},  # header, not URL: keys stay out of logs
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _text_of(data: dict[str, Any]) -> str:
    cands = data.get("candidates") or []
    if not cands:
        raise LLMError(f"no candidates (blocked?): {str(data.get('promptFeedback'))[:120]}")
    parts = (cands[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        raise LLMError(f"empty answer (finishReason={cands[0].get('finishReason')})")
    return text


PROVIDERS = (  # OpenAI-style APIs; each is used only when its key is set
    ("GROQ", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
    ("CEREBRAS", "https://api.cerebras.ai/v1", "llama-3.3-70b"),
    ("MISTRAL", "https://api.mistral.ai/v1", "mistral-small-latest"),
    ("OPENROUTER", "https://openrouter.ai/api/v1", "meta-llama/llama-3.3-70b-instruct:free"),
)


def _others(prompt, json_mode, temperature, errors):
    for name, base, model in PROVIDERS:
        key = os.environ.get(f"{name}_API_KEY")
        if not key:
            continue
        body = {"model": os.environ.get(f"{name}_MODEL", model), "temperature": temperature, "messages": [{"role": "user", "content": prompt}]}
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        try:
            req = urllib.request.Request(f"{base}/chat/completions", json.dumps(body).encode(), {"content-type": "application/json", "authorization": f"Bearer {key}", "user-agent": "KIRA-pipeline/1.0"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read())["choices"][0]["message"]["content"]
        except Exception as e:  # noqa: BLE001
            errors.append(f"{name}: {type(e).__name__}")
    return None


def generate_text(
    prompt: str,
    api_key: str | None = None,
    *,
    json_mode: bool = False,
    search: bool = False,
    prefer_other: bool = False,  # reviewer jobs go to a second provider first
    temperature: float = 0.8,
    retries: int = 2,
    timeout: int = 90,
    post: Callable[..., dict[str, Any]] = _post,
    sleep: Callable[[float], None] = time.sleep,
) -> str:
    api_key = api_key or os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise LLMError("GEMINI_API_KEY is not set")
    body: dict[str, Any] = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": temperature},
    }
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    if search:  # live Google Search grounding (not allowed together with JSON mode)
        body["tools"] = [{"google_search": {}}]
    errors: list[str] = []
    started = time.monotonic()
    if prefer_other and not search and (text := _others(prompt, json_mode, temperature, errors)):
        return text
    for round_no in range(3):  # cooldown rounds: quotas and overloads usually clear
        if round_no:
            if time.monotonic() - started > 300:  # never eat the whole job
                break
            if not any(c in e for e in errors[-8:] for c in ("429", "500", "502", "503", "504", "Error")):
                break
            sleep(25 * round_no)
        for model in model_chain():
            for attempt in range(retries + 1):
                try:
                    return _text_of(post(f"{API_ROOT}/{model}:generateContent", body, api_key, timeout))
                except urllib.error.HTTPError as e:
                    if e.code in (401, 403):
                        raise LLMError(f"Gemini key refused (HTTP {e.code}). Check GEMINI_API_KEY.") from None
                    errors.append(f"{model}: HTTP {e.code}")
                    if e.code in RETRYABLE and attempt < retries:
                        sleep(min(2 ** attempt * 3, 20))
                        continue
                    break  # 404 (retired model), 400, or retries used up: next model
                except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as e:
                    errors.append(f"{model}: {type(e).__name__}")
                    if attempt < retries:
                        sleep(min(2 ** attempt * 3, 20))
                        continue
                    break
                except LLMError as e:  # empty/blocked answer: another model may answer
                    errors.append(f"{model}: {e}")
                    break
        if not search and (text := _others(prompt, json_mode, temperature, errors)):
            return text
    raise LLMError("All Gemini models failed: " + "; ".join(errors)[-400:])


def extract_json(text: str) -> Any:
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.I).strip()
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        pass
    start, end = t.find("{"), t.rfind("}")
    if start != -1 and end > start:
        return json.loads(t[start : end + 1])
    raise ValueError(f"no JSON object in answer: {text[:120]!r}")


def generate_json(prompt: str, api_key: str | None = None, *, temperature: float = 0.8, attempts: int = 2, **kw: Any) -> Any:
    last: Exception | None = None
    for i in range(attempts):
        raw = generate_text(prompt, api_key, json_mode=True, temperature=max(0.2, temperature - 0.3 * i), **kw)
        try:
            return extract_json(raw)
        except ValueError as e:
            last = e
    raise LLMError(f"Gemini did not return valid JSON: {last}")
