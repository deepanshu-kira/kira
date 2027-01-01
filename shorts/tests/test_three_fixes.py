from engine import hindi_speech
from engine.scene_renderer import vary_cameras


def test_latin_words_and_acronyms_are_spoken_in_hindi():
    out = hindi_speech.speakable("ये AI वाला video 5 बार share करो")
    assert out == "ये ए आई वाला वीडियो पाँच बार शेयर करो"


def test_camera_never_repeats_back_to_back():
    moves = vary_cameras([{"camera": "zoom_in"}] * 6)
    assert moves[0] == "zoom_in"
    assert all(a != b for a, b in zip(moves, moves[1:]))


def test_reach_analysis_reaches_story_shorts():
    from engine.voiceprefs import apply_tune
    s, n = apply_tune({"story_target_seconds": 55}, {}, {"seconds": 30, "hook": True})
    assert s["story_target_seconds"] == 50 and "first" in n["tune_rules"]
