import json

import pytest

from engine import safejson

HEAD = '{\n  "videos": [\n    {"run_id": "a", "created_at": "1"}'
TAIL = '\n  ]\n}'


def test_conflict_markers_keep_every_record(tmp_path):
    p = tmp_path / "state.json"
    p.write_text(HEAD + ',\n<<<<<<< HEAD\n    {"run_id": "b", "created_at": "3"}\n=======\n    {"run_id": "c", "created_at": "2"}\n>>>>>>> x' + TAIL, encoding="utf-8")
    assert [v["run_id"] for v in safejson.read(p)["videos"]] == ["a", "c", "b"]
    assert len(json.loads(p.read_text(encoding="utf-8"))["videos"]) == 3  # repaired on disk too


def test_public_is_not_turned_back_into_private():
    merged = safejson.merge({"videos": [{"run_id": "a", "privacy_status": "public"}]}, {"videos": [{"run_id": "a", "privacy_status": "private"}]})
    assert merged["videos"] == [{"run_id": "a", "privacy_status": "public"}]


def test_broken_file_is_never_read_as_empty(tmp_path):
    p = tmp_path / "state.json"
    p.write_text('{"videos": [', encoding="utf-8")
    with pytest.raises(safejson.CorruptStateError):
        safejson.read(p, {"videos": []})


def test_missing_file_gives_default_and_bom_is_fine(tmp_path):
    assert safejson.read(tmp_path / "none.json", {"videos": []}) == {"videos": []}
    p = tmp_path / "bom.json"
    p.write_text('{"a": 1}', encoding="utf-8-sig")
    assert safejson.read(p) == {"a": 1}
