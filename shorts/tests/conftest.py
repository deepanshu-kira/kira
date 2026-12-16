"""Tests stay offline: no Gemini voice or image calls."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import images, tts  # noqa: E402


@pytest.fixture(autouse=True)
def offline_media(monkeypatch):
    def no_voice(*a, **k):
        raise RuntimeError("offline")
    monkeypatch.setattr(tts, "_gemini", no_voice)
    monkeypatch.setattr(images, "add_images", lambda *a, **k: [])
