import io
import urllib.error

import pytest

from brandmedia import kira


def _fake(monkeypatch, outcomes):
    calls = []

    def urlopen(req, timeout):
        calls.append(1)
        o = outcomes[min(len(calls) - 1, len(outcomes) - 1)]
        if isinstance(o, Exception):
            raise o
        return io.BytesIO(o)
    monkeypatch.setattr(kira.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(kira.time, "sleep", lambda s: None)
    return calls


def test_a_dropped_connection_is_tried_again(monkeypatch):
    calls = _fake(monkeypatch, [urllib.error.URLError(ConnectionResetError(104, "reset")), ConnectionResetError(), b'{"ok": true}'])
    assert kira._send(None, 1, "x") == {"ok": True} and len(calls) == 3


def test_it_gives_up_and_does_not_retry_a_refusal(monkeypatch):
    calls = _fake(monkeypatch, [urllib.error.URLError("down")])
    with pytest.raises(urllib.error.URLError):
        kira._send(None, 1, "x")
    assert len(calls) == 5
    calls = _fake(monkeypatch, [urllib.error.HTTPError("u", 403, "no", {}, None)])
    with pytest.raises(urllib.error.HTTPError):
        kira._send(None, 1, "x")
    assert len(calls) == 1
