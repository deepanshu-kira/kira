"""Makes a Hindi line easy to pronounce: digits -> Hindi words, Latin-script words -> Devanagari. Own fixes: config/pronunciation.json."""
from __future__ import annotations

import json
import re
from pathlib import Path

NUM = ("शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस "
       "इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ "
       "इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे "
       "इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे").split()
WORDS = {
    "isro": "इसरो", "nasa": "नासा",
    "marvel": "मार्वल", "dc": "डीसी", "mcu": "एम सी यू", "avengers": "अवेंजर्स", "batman": "बैटमैन", "superman": "सुपरमैन", "spider-man": "स्पाइडर मैन", "spiderman": "स्पाइडर मैन",
    "thanos": "थानोस", "iron": "आयरन", "man": "मैन", "doctor": "डॉक्टर", "doom": "डूम", "movie": "मूवी", "trailer": "ट्रेलर", "theory": "थ्योरी", "fans": "फैन्स",
    "scene": "सीन", "secret": "सीक्रेट", "power": "पावर", "subscribe": "सब्सक्राइब", "comment": "कमेंट", "follow": "फॉलो", "like": "लाइक", "part": "पार्ट",
    "video": "वीडियो",
    "short": "शॉर्ट",
    "shorts": "शॉर्ट्स",
    "channel": "चैनल",
    "share": "शेयर",
    "save": "सेव",
    "story": "स्टोरी",
    "game": "गेम",
    "phone": "फ़ोन",
    "mobile": "मोबाइल",
    "app": "ऐप",
    "online": "ऑनलाइन",
    "internet": "इंटरनेट",
    "google": "गूगल",
    "youtube": "यूट्यूब",
    "instagram": "इंस्टाग्राम",
    "website": "वेबसाइट",
    "business": "बिज़नेस",
    "hotel": "होटल",
    "offer": "ऑफ़र",
    "free": "फ़्री",
    "new": "न्यू",
    "year": "ईयर",
    "real": "रियल",
    "fact": "फ़ैक्ट",
    "facts": "फ़ैक्ट्स",
    "science": "साइंस",
    "space": "स्पेस",
    "robot": "रोबोट",
    "computer": "कंप्यूटर",
    "hero": "हीरो",
    "villain": "विलेन",
    "king": "किंग",
    "war": "वॉर",
    "first": "फ़र्स्ट",
    "last": "लास्ट",
    "time": "टाइम",
}
ACRONYMS = {"AI", "ATM", "CEO", "GPS", "TV", "UPI", "USB", "OTP", "SIM", "PM", "CM", "IPL", "UFO", "DNA"}
LETTERS = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ए बी सी डी ई एफ़ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई ज़ेड".split()))


def number(n: int) -> str:
    if n < 100:
        return NUM[n]
    if 1100 <= n <= 1999:  # saal: unnees sau ninyanve
        head, rest = divmod(n, 100)
        return f"{NUM[head]} सौ" + (f" {NUM[rest]}" if rest else "")
    for size, name in ((10_000_000, "करोड़"), (100_000, "लाख"), (1000, "हज़ार"), (100, "सौ")):
        if n >= size:
            head, rest = divmod(n, size)
            return f"{number(head)} {name}" + (f" {number(rest)}" if rest else "")
    return str(n)


def speakable(text: str, config: Path = Path(__file__).resolve().parents[1] / "config" / "pronunciation.json") -> str:
    if not re.search("[\\u0900-\\u097f]", text):  # not a Hindi line: leave it alone
        return text
    words = dict(WORDS)
    try:
        words.update({str(k).lower(): str(v) for k, v in json.loads(config.read_text(encoding="utf-8")).items()})
    except (OSError, ValueError, AttributeError):
        pass
    text = re.sub(r"(?<=\d),(?=\d)", "", text)
    text = re.sub(r"(?<![A-Za-z\d.])\d{1,9}(?![A-Za-z\d]|\.\d)", lambda m: number(int(m[0])), text)
    text = text.replace("%", " प्रतिशत").replace("&", " और ")
    text = re.sub(r"[A-Za-z]+(?:-[A-Za-z]+)*", lambda m: words.get(m[0].lower()) or (" ".join(LETTERS[c] for c in m[0]) if m[0] in ACRONYMS else m[0]), text)
    return " ".join(text.split())
