"""THE VOICE LAYER of an Instagram reel, apart from the picture and the script writer.

  1. TEXT       `clean_line` / `prepare_script`: only the words to be said. Stage directions, speaker names, labels, emoji, links and English instructions are removed.
  2. DIRECTION  `direction`: one short paragraph for the "do not speak" notes. Short on purpose: long notes are what a generative voice reads aloud.
  3. PROFILE    `Profile`: speed, pauses, pitch. Loaded from settings/env and clamped to safe ranges.
  4. GUARD      `Verifier` LISTENS to every clip made with notes and compares it with the script. Extra words = the clip is thrown away. If it cannot listen,
                the line is made again WITHOUT notes (engine/tts.py), so there is nothing that could have been read out.
  Then `apply_pitch` lowers the voice a little (length unchanged) and `audit` refuses obviously broken sound.

Settings (settings.json / settings.example.json): reel_voice_speed (env BRAND_VOICE_SPEED), reel_pause_cap, reel_target_wps, reel_story_target_wps, reel_even_max,
reel_voice_pitch in semitones (env BRAND_VOICE_PITCH), reel_voice_rate + reel_edge_pitch (edge-tts fallback), reel_voice (env BRAND_GEMINI_VOICE).
BRAND_VOICE_VERIFY=0 turns the listening check off.
"""
from __future__ import annotations

import base64
import difflib
import os
import re
import subprocess
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Mapping

from engine import llm, pace, tts, voiceover

DEVANAGARI = re.compile("[\u0900-\u097f]")


# ---- 1. TEXT ----------------------------------------------------------------------------------------------------------------------
class ScriptError(ValueError):
    """A scene has nothing sayable left after cleaning."""


_ZERO_WIDTH = re.compile("[\u200b\u2060\ufeff]")  # ZWJ / ZWNJ stay: Devanagari conjuncts need them
_CTRL = re.compile("[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]")
_MARKDOWN = re.compile(r"(?m)^\s*(?:#{1,6}\s+|[-*\u2022]\s+|\d{1,2}[.)]\s+)|[*_]{2,}")
_PAREN = re.compile(r"[(\uff08][^)\uff09]{0,60}[)\uff09]")  # (हँसते हुए) / (smiling)
_SPEAKER = re.compile(r"^\s*(?:ara|raju(?:\s+bhaiya)?|meera|आरा|राजू(?:\s+भैया)?|मीरा)\s*[:\uff1a\-\u2013\u2014]\s*", re.I)
_LABEL_EN = re.compile(r"^\s*[A-Za-z][A-Za-z ]{0,24}[:\uff1a]\s+")  # "Tone: warm ..."
_TAGS = re.compile(r"(?<!\w)[#@][^\s,;:!?।.]+")  # hashtags and @mentions go with their word
_LEAD = re.compile(r"^[\s,;:\-\u2013\u2014]+")
_END = "।.!?…"
INSTRUCTION_WORDS = frozenset(
    """speak speaking spoken say saying read reading aloud voice voices voiceover narrator narrate narration announcer robot robotic tone pitch pace pacing speed
    slow slowly fast quickly softly gently loudly whisper whispers whispering smile smiling smiles laugh laughing sigh sighs breath breathe pause pauses emphasis
    emphasize stress natural naturally friendly warm warmly excited energetic cheerful calm calmly dramatic emotion emotional feeling accent style delivery
    director directors notes note instruction instructions transcript prompt script scene hook cta outro intro sfx""".split())
INSTRUCTION_WORDS_DEV = ("नेचुरल", "फ्रेंडली", "नैरेटर", "एनाउंसर", "रोबोट", "टोन", "पिच", "स्पीक", "वॉइस", "वॉयस", "नोट", "नोट्स", "स्टाइल", "डायरेक्टर",
                         "ट्रांसक्रिप्ट", "इंस्ट्रक्शन", "इंस्ट्रक्शंस", "डिलीवरी", "एक्सेंट", "पॉज", "पॉज़")


def _is_latin(tok: str) -> bool:
    return bool(re.search(r"[A-Za-z]", tok)) and not DEVANAGARI.search(tok)


def _strip_instruction_runs(t: str) -> str:
    """Drops a run of English words that holds TWO or more instruction words. One is not enough: "Website slow है" is a normal line."""
    toks = t.split()
    keep = [True] * len(toks)
    i = 0
    while i < len(toks):
        j = i
        while j < len(toks) and _is_latin(toks[j]):
            j += 1
        if sum(re.sub(r"[^a-z]", "", w.lower()) in INSTRUCTION_WORDS for w in toks[i:j]) >= 2:
            keep[i:j] = [False] * (j - i)
        i = max(j, i + 1)
    return " ".join(w for w, k in zip(toks, keep) if k)


def _finish(t: str, limit: int) -> str:
    t = " ".join(t.split())
    t = re.sub(r"\s+([,;:!?।…])", r"\1", t).strip(" ,;:-\u2013\u2014")
    if len(t) > limit:  # never cut inside a word
        cut = t[:limit]
        k = max(cut.rfind(c) for c in _END)
        cut = cut[:k + 1] if k >= limit * 0.5 else (cut[:cut.rfind(" ")] if " " in cut else cut)
        t = cut.rstrip(" ,;:-\u2013\u2014")
    if t and t[-1] not in _END:  # a clear sentence end, where the one-take can be cut
        t += "।" if DEVANAGARI.search(t) else "."
    return t


def clean_line(raw: Any, limit: int = 190) -> str:
    """The words the voice may say for ONE scene. Safe to call twice."""
    t = unicodedata.normalize("NFC", str(raw or ""))
    t = _ZERO_WIDTH.sub("", _CTRL.sub(" ", t))
    t = _TAGS.sub(" ", _MARKDOWN.sub(" ", t))
    t = voiceover.strip_directions(t)
    t = re.sub(r"[()\uff08\uff09]", " ", _PAREN.sub(" ", t))
    for _ in range(4):  # labels can be stacked
        before = t
        t = _SPEAKER.sub("", _LEAD.sub("", _strip_instruction_runs(_LABEL_EN.sub("", t))))
        if t == before:
            break
    return _finish(tts.clean_for_speech(t), limit)


def prepare_script(items: list[dict[str, Any]]) -> list[str]:
    """Puts the cleaned line into item["narration"] (the ONLY text the voice and the captions use)."""
    lines = []
    for i, it in enumerate(items):
        t = clean_line(it.get("narration") or it.get("voice") or "", limit=240)
        if not t:
            raise ScriptError(f"scene {i + 1}: nothing left to say after removing directions and labels")
        it["narration"] = t
        lines.append(t)
    return lines


# ---- 2. DIRECTION -----------------------------------------------------------------------------------------------------------------
TIPS_DIRECTION = ("Relaxed, warm, everyday Hindi, like a friendly young Indian person explaining something useful to a friend. Calm, steady pitch, a light smile, "
                  "an easy natural pace: unhurried, never slow. Normal short pauses between sentences.")
STORY_DIRECTION = ("A warm, friendly Indian storyteller telling a short true-to-life story in everyday Hindi. Real feeling, calm steady pitch, an easy natural "
                   "pace, normal short pauses between sentences.")


def direction(story: bool) -> str:
    return STORY_DIRECTION if story else TIPS_DIRECTION


# ---- 3. PROFILE -------------------------------------------------------------------------------------------------------------------
def _num(v: Any, default: float, lo: float, hi: float) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return default
    return default if x != x else max(lo, min(hi, x))


def _rate(v: Any, default: str) -> str:
    s = str(v if v is not None else "").strip()
    return s if re.fullmatch(r"[+-]\d{1,2}%", s) else default


def _hz(v: Any, default: str) -> str:
    m = re.fullmatch(r"\s*([+-]?\d{1,2})(?:\.\d+)?\s*(?:hz)?\s*", str(v if v is not None else ""), re.I)
    return f"{max(-20, min(10, int(m.group(1)))):+d}Hz" if m else default


@dataclass(frozen=True)
class Profile:
    gemini_voice: str = "Puck"
    speed: float = 1.0
    pause_cap: float = 0.20
    target_wps: float = 2.6
    story_wps: float = 2.4
    even_max: float = 1.06
    pitch: float = 0.0  # semitones, Gemini voice (negative = less sharp)
    edge_voice: str = "hi-IN-MadhurNeural"
    edge_rate: str = "+0%"
    edge_pitch: str = "+0Hz"
    verify: bool = True
    notes: bool = False  # True sends delivery notes to the voice; it sometimes reads them aloud

    def wps(self, story: bool) -> float:
        return min(self.target_wps, self.story_wps) if story else self.target_wps

    @classmethod
    def load(cls, settings: Mapping[str, Any] | None = None, env: Mapping[str, str] | None = None) -> "Profile":
        s, e, d = dict(settings or {}), (os.environ if env is None else env), cls()
        gem = str(e.get("BRAND_GEMINI_VOICE") or s.get("reel_voice") or e.get("GEMINI_TTS_VOICE") or d.gemini_voice).strip()
        edge = str(e.get("BRAND_VOICE") or (s.get("voice") or {}).get("hi") or d.edge_voice).strip()
        return cls(
            gemini_voice=gem if re.fullmatch(r"[A-Za-z]{3,24}", gem) else d.gemini_voice,
            speed=_num(e.get("BRAND_VOICE_SPEED") or s.get("reel_voice_speed"), d.speed, 1.0, 1.15),
            pause_cap=_num(s.get("reel_pause_cap"), d.pause_cap, 0.10, 0.45),
            target_wps=_num(s.get("reel_target_wps"), d.target_wps, 2.0, 3.4),
            story_wps=_num(s.get("reel_story_target_wps"), d.story_wps, 2.0, 3.4),
            even_max=_num(s.get("reel_even_max"), d.even_max, 1.0, 1.25),
            pitch=_num(e.get("BRAND_VOICE_PITCH") or s.get("reel_voice_pitch"), d.pitch, -3.0, 1.0),
            edge_voice=edge if re.fullmatch(r"[a-z]{2}-[A-Z]{2}-\w{3,30}Neural", edge) else d.edge_voice,
            edge_rate=_rate(e.get("BRAND_VOICE_RATE") or s.get("reel_voice_rate"), d.edge_rate),
            edge_pitch=_hz(s.get("reel_edge_pitch"), d.edge_pitch),
            notes=str(s.get("reel_voice_notes", "")).strip().lower() in ("1", "true", "yes", "on"),
            verify=str(e.get("BRAND_VOICE_VERIFY", "1")).strip().lower() not in ("0", "false", "no", "off"),
        )

    def describe(self) -> str:
        return (f"speed x{self.speed:.2f}, even-pace <= x{self.even_max:.2f}, {self.target_wps:.2f} words/s, pause cap {self.pause_cap:.2f}s, "
                f"pitch {self.pitch:+.1f} st, listening check {'on' if self.verify else 'off'}")


# ---- 4. GUARD ---------------------------------------------------------------------------------------------------------------------
_VOWELS = str.maketrans({"ि": "ी", "ु": "ू", "इ": "ई", "उ": "ऊ", "ै": "े", "ऐ": "ए", "ौ": "ो", "औ": "ओ", "ॉ": "ो", "ऑ": "ओ", "ँ": "", "ं": "", "ः": "", "़": ""})


def _canon(word: str) -> str:
    w = unicodedata.normalize("NFD", word).lower()
    return "".join(ch for ch in w if unicodedata.category(ch)[0] in "LMN").translate(_VOWELS)


def _tokens(text: str) -> list[tuple[str, str]]:
    return [(raw, c) for raw in str(text or "").split() if (c := _canon(raw))]


_VOCAB = frozenset(_canon(w) for w in (*INSTRUCTION_WORDS, *INSTRUCTION_WORDS_DEV))


def _similar(a: str, b: str) -> bool:
    if a == b:
        return True
    return min(len(a), len(b)) >= 4 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.72


def _match_flags(exp: list[str], hyp: list[str]) -> list[bool]:
    """For every heard word: is it (about) a word of the script, in order? (longest common subsequence)"""
    n, m = len(exp), len(hyp)
    same = [[_similar(a, b) for b in hyp] for a in exp]
    table = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            table[i][j] = table[i + 1][j + 1] + 1 if same[i][j] else max(table[i + 1][j], table[i][j + 1])
    flags, i, j = [False] * m, 0, 0
    while i < n and j < m:
        if same[i][j] and table[i][j] == table[i + 1][j + 1] + 1:
            flags[j] = True
            i, j = i + 1, j + 1
        elif table[i + 1][j] >= table[i][j + 1]:
            i += 1
        else:
            j += 1
    return flags


MAX_EXTRA_EDGE, MAX_EXTRA_RUN, MAX_VOCAB, MIN_PRECISION = 2, 4, 1, 0.6


@dataclass
class Heard:
    expected: int
    heard: int
    matched: int
    head: list[str] = field(default_factory=list)
    tail: list[str] = field(default_factory=list)
    longest_run: int = 0
    vocab: list[str] = field(default_factory=list)

    @property
    def precision(self) -> float:
        return self.matched / self.heard if self.heard else 1.0

    def problem(self) -> str | None:
        if len(self.head) > MAX_EXTRA_EDGE:
            return f"{len(self.head)} extra words BEFORE the script: {' '.join(self.head[:8])!r}"
        if len(self.tail) > MAX_EXTRA_EDGE:
            return f"{len(self.tail)} extra words AFTER the script: {' '.join(self.tail[:8])!r}"
        if self.longest_run > MAX_EXTRA_RUN:
            return f"a run of {self.longest_run} words that are not in the script"
        if len(self.vocab) > MAX_VOCAB:
            return f"instruction words were spoken: {' '.join(self.vocab[:6])!r}"
        if self.precision < MIN_PRECISION:
            return f"only {self.precision:.0%} of what was spoken is the script"
        return None


def compare(expected: str, heard: str) -> Heard:
    exp, hyp = _tokens(expected), _tokens(heard)
    flags = _match_flags([c for _, c in exp], [c for _, c in hyp])
    matched = sum(flags)
    first = flags.index(True) if matched else len(hyp)
    last = len(hyp) - 1 - flags[::-1].index(True) if matched else -1
    run = best = 0
    for f in flags[first:last + 1]:
        run = 0 if f else run + 1
        best = max(best, run)
    return Heard(expected=len(exp), heard=len(hyp), matched=matched, head=[r for r, _ in hyp[:first]], tail=[r for r, _ in hyp[last + 1:]] if matched else [],
                 longest_run=best, vocab=[r for (r, c), f in zip(hyp, flags) if not f and c in _VOCAB])


ASR_PROMPT = ("Transcribe exactly what is spoken in this audio, word for word, including any extra words that do not belong to a normal script. "
              "Write Hindi in Devanagari and English words in Latin letters. Do not translate, correct or add anything. Output only the transcription.")


def _tidy_transcript(t: str) -> str:
    t = re.sub(r"```[a-z]*|\[[^\]\n]{0,30}\]|\([^)\n]{0,30}\)", " ", t)
    t = " ".join(t.split())
    t = re.sub(r"(?i)^(?:sure[,!. ]*)?(?:here(?:'s| is)[^:]{0,60}:|transcri\w*\s*:)\s*", "", t)
    return t.strip("\"\u201c\u201d ")


class Verifier:
    """Listens to a clip with Gemini and says whether it is the script and nothing else. Never raises."""

    def __init__(self, key: str, *, post: Callable[..., dict[str, Any]] | None = None, models: list[str] | None = None) -> None:
        self.key, self.post, self.models = key, post, models
        self.last_error = ""

    def transcribe(self, wav: Path) -> str | None:
        try:
            audio = base64.b64encode(Path(wav).read_bytes()).decode()
        except OSError as e:
            self.last_error = type(e).__name__
            return None
        body = {"contents": [{"parts": [{"text": ASR_PROMPT}, {"inlineData": {"mimeType": "audio/wav", "data": audio}}]}], "generationConfig": {"temperature": 0.0}}
        for model in (self.models or llm.model_chain()):
            try:
                text = _tidy_transcript(llm._text_of((self.post or llm._post)(f"{llm.API_ROOT}/{model}:generateContent", body, self.key, 90)))
                if text:
                    return text
            except Exception as e:  # noqa: BLE001
                self.last_error = f"{model}: {type(e).__name__} {getattr(e, 'code', '')}".strip()
        return None

    def check(self, wav: Path, text: str) -> str | None:
        """The `check` hook of engine/tts._gemini: None = fine, tts.UNVERIFIED = could not listen (make it without notes), else the reason to reject."""
        heard = self.transcribe(wav)
        if heard is None:
            print(f"      Voice check: could not listen ({self.last_error or 'no answer'}); making this clip again without delivery notes")
            return tts.UNVERIFIED
        rep = compare(text, heard)
        why = rep.problem()
        print(f"      Voice check: {rep.matched}/{rep.heard} spoken words are the script" + (f"; REJECTED: {why}" if why else ""))
        return why


def make_verifier(profile: Profile, key: str) -> Verifier | None:
    return Verifier(key) if (profile.verify and key) else None


# ---- 5. PITCH and the last check --------------------------------------------------------------------------------------------------
def _sample_rate(path: Path) -> int:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
                       capture_output=True, text=True)
    try:
        return int(r.stdout.strip())
    except ValueError:
        return 48000


def pitch_filter(sample_rate: int, semitones: float) -> str:
    new_rate = max(8000, int(round(sample_rate * 2.0 ** (semitones / 12.0))))
    return f"asetrate={new_rate},aresample=48000,atempo={sample_rate / new_rate:.6f}"


def shift_pitch(src: Path, dst: Path, semitones: float) -> None:
    r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-af", pitch_filter(_sample_rate(src), semitones), "-ar", "48000", "-ac", "1", str(dst)],
                       capture_output=True, text=True)
    if r.returncode != 0 or not dst.is_file() or dst.stat().st_size < 1000:
        raise RuntimeError("pitch shift failed: " + r.stderr[-200:])


def apply_pitch(items: list[dict[str, Any]], work: Path, semitones: float) -> int:
    """Lowers the pitch of every scene (length unchanged). All or nothing, so one video never has two different pitches. Never raises."""
    if abs(semitones) < 0.05:
        return 0
    try:
        done = []
        for i, it in enumerate(items):
            dst = work / f"scene_{i:02d}.pitch.wav"
            shift_pitch(Path(it["audio_path"]), dst, semitones)
            done.append((dst, pace.probe_duration(dst)))
    except Exception as e:  # noqa: BLE001
        print(f"      Pitch step skipped ({type(e).__name__}: {str(e)[:100]})")
        return 0
    for it, (dst, new) in zip(items, done):
        old = float(it.get("duration_seconds") or 0)
        if old > 0 and abs(new - old) > 0.02:
            k = new / old
            it["words"] = [{**w, "start": round(w["start"] * k, 3), "end": round(w["end"] * k, 3)} for w in it.get("words") or []]
        it["audio_path"], it["duration_seconds"] = str(dst), new
    return len(done)


def audit(items: list[dict[str, Any]]) -> list[str]:
    bad = []
    for i, it in enumerate(items):
        words, d, path = len(str(it.get("narration", "")).split()), float(it.get("duration_seconds") or 0), str(it.get("audio_path") or "")
        if not path or not Path(path).is_file() or d <= 0.2:
            bad.append(f"scene {i + 1}: no sound")
        elif words >= 4 and not 0.9 <= words / d <= 7.0:
            bad.append(f"scene {i + 1}: {d:.1f}s for {words} words")
    return bad
