"""Pictures: photo cards (1080x1350 JPEG) and reel scene frames (1080x1920 PNG), drawn with the browser that is already installed for the Shorts. Brand: ink black, ember orange, bone white (the Scaleara website)."""

from __future__ import annotations

import html
from pathlib import Path

FONTS = Path(__file__).resolve().parents[1] / "templates" / "fonts"
E = html.escape

CSS = """
@font-face{font-family:Anton;src:url('file://%(f)s/Anton-Regular.ttf')}
@font-face{font-family:Hind;font-weight:600;src:url('file://%(f)s/hind-latin-600-normal.woff2')}
@font-face{font-family:Hind;font-weight:700;src:url('file://%(f)s/hind-latin-700-normal.woff2')}
*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#0d0b0a;--smoke:#171412;--line:#2a2521;--bone:#f1ebe3;--ash:#a39a90;--ember:#ff5a2c;--ok:#3ddc97}
html,body{width:%(w)dpx;height:%(h)dpx;background:var(--ink);color:var(--bone);font-family:Hind,'DejaVu Sans',sans-serif;overflow:hidden}
.bg{position:absolute;inset:0;background:radial-gradient(circle at %(gx)s %(gy)s,rgba(255,90,44,.30),rgba(255,90,44,0) 46%%),repeating-linear-gradient(135deg,#120f0d 0 18px,#0d0b0a 18px 36px)}
.wrap{position:absolute;inset:0;padding:84px 78px;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:center}
.logo{font-family:Hind,'DejaVu Sans',sans-serif;font-weight:700;font-size:56px;letter-spacing:-1px;line-height:1}.logo i{font-style:italic;color:var(--ember)}.logo img{height:64px;display:block}
.chip{font-weight:700;font-size:30px;color:var(--ember);border:2px solid var(--ember);border-radius:999px;padding:8px 26px;text-transform:uppercase;letter-spacing:1px}
h1{font-family:Anton;font-weight:400;text-transform:uppercase;line-height:1.02;letter-spacing:.5px}
h1 em{font-style:normal;color:var(--ember)}
.foot{margin-top:auto;display:flex;justify-content:space-between;align-items:center;border-top:2px solid var(--line);padding-top:30px;font-size:32px;color:var(--ash);font-weight:600}
.foot b{color:var(--bone)}
"""


ASSETS = Path(__file__).resolve().parent / "assets"


def logo_html() -> str:
    """The ScaleAra mark exactly as on the website: "Scale" plain, "Ara" in italic ember. Drop the real logo file into brandmedia/assets/ (logo.svg or logo.png)
    and it is used instead, on every photo card and every reel."""
    for name in ("logo.svg", "logo.png", "logo.webp"):
        f = ASSETS / name
        if f.is_file():
            return f"<img alt='ScaleAra' src='{f.resolve().as_uri()}'>"
    return "Scale<i>Ara</i>"


def _page(w: int, h: int, body: str, gx: str = "85%", gy: str = "8%") -> str:
    return f"<!doctype html><meta charset=utf-8><style>{CSS % {'f': FONTS.as_posix(), 'w': w, 'h': h, 'gx': gx, 'gy': gy}}{{extra}}</style><body><div class=bg></div>{body}"


def _em(headline: str) -> str:
    """The last two words are drawn in ember orange."""
    ws = headline.split()
    if len(ws) < 3:
        return E(headline)
    return E(" ".join(ws[:-2])) + " <em>" + E(" ".join(ws[-2:])) + "</em>"


def card_html(c: dict, tag: str, n: int = 0, bg: str = "") -> str:
    top = f"<div class=top><div class=logo>{logo_html()}</div><div class=chip>{E(tag[:26])}</div></div>"
    foot = "<div class=foot><span>Apna brand grow karo</span><b>WhatsApp: link in bio</b></div>"
    lay = c["layout"]
    extra = ""
    if lay == "list":
        rows = "".join(f"<div class=row><span class=num>{i + 1}</span><span class=txt>{E(p)}</span></div>" for i, p in enumerate(c["points"]))
        body = f"<div class=wrap>{top}<h1 style='font-size:118px;margin:70px 0 56px'>{_em(c['headline'])}</h1><div class=rows>{rows}</div>{foot}</div>"
        extra = ".rows{display:flex;flex-direction:column;gap:26px}.row{display:flex;align-items:center;gap:30px;background:var(--smoke);border:2px solid var(--line);border-radius:22px;padding:30px 34px}.num{flex:none;width:86px;height:86px;border-radius:50%;background:var(--ember);color:#160905;font-family:Anton;font-size:50px;display:grid;place-items:center}.txt{font-size:50px;font-weight:700;line-height:1.15}"
    elif lay == "versus":
        def panel(label: str, items: list[str], cls: str) -> str:
            li = "".join(f"<p>{E(x)}</p>" for x in items)
            return f"<div class='pan {cls}'><span class=lab>{label}</span>{li}</div>"
        body = f"<div class=wrap>{top}<h1 style='font-size:112px;margin:64px 0 48px'>{_em(c['headline'])}</h1>{panel('Galat', c['wrong'], 'bad')}{panel('Sahi', c['right'], 'good')}{foot}</div>"
        extra = ".pan{border-radius:24px;padding:32px 38px;margin-bottom:26px;background:var(--smoke);border:3px solid var(--line)}.pan p{font-size:46px;font-weight:700;line-height:1.2;margin-top:12px}.lab{font-family:Anton;font-size:44px;letter-spacing:2px;text-transform:uppercase}.bad{border-color:var(--ember)}.bad .lab{color:var(--ember)}.good{border-color:var(--ok)}.good .lab{color:var(--ok)}"
    else:
        body = f"<div class=wrap>{top}<div style='margin:auto 0'><h1 style='font-size:148px'>{_em(c['headline'])}</h1><p class=sub>{E(c['sub'])}</p></div>{foot}</div>"
        extra = ".sub{margin-top:44px;font-size:48px;line-height:1.3;color:var(--ash);font-weight:600;max-width:900px}"
    if bg:  # an AI picture behind the words, darkened so the text stays easy to read
        extra += f".bg{{background:linear-gradient(180deg,rgba(13,11,10,.80),rgba(13,11,10,.66) 45%,rgba(13,11,10,.90)),url('{bg}') center/cover}}"
    return _page(1080, 1350, body).replace("{extra}", extra)


def scene_html(sc: dict, i: int, total: int) -> str:
    last = i == total - 1
    gx, gy = [("82%", "14%"), ("15%", "30%"), ("85%", "62%"), ("20%", "80%"), ("50%", "40%")][i % 5]
    bar = "".join(f"<span class='{'on' if k <= i else ''}'></span>" for k in range(total))
    top = f"<div class=top><div class=logo>{logo_html()}</div></div><div class=prog>{bar}</div>"
    if last:
        mid = f"<div class=mid><div class=big style='font-size:230px'>Scale<i>Ara</i></div><p class=sub>{E(sc['sub'])}</p><div class=btn>WhatsApp karo</div></div>"
    elif i == 0:
        mid = f"<div class=mid><h1 style='font-size:176px'>{_em(sc['screen'])}</h1><p class=sub>{E(sc['sub'])}</p></div>"
    else:
        mid = f"<div class=mid><div class=badge>{i:02d}</div><h1 style='font-size:162px'>{_em(sc['screen'])}</h1><p class=sub>{E(sc['sub'])}</p></div>"
    body = f"<div class=wrap style='padding:110px 78px 150px'>{top}{mid}<div class=foot><span>Apna brand grow karo</span><b>link in bio</b></div></div>"
    extra = (".prog{display:flex;gap:12px;margin-top:40px}.prog span{flex:1;height:10px;border-radius:6px;background:var(--line)}.prog span.on{background:var(--ember)}"
             ".mid{margin:auto 0}.big{font-family:Hind;font-weight:700;line-height:1}.big i{font-style:italic;color:var(--ember)}"
             ".badge{font-family:Anton;font-size:120px;color:var(--ember);margin-bottom:10px}"
             ".sub{margin-top:50px;font-size:60px;line-height:1.25;color:var(--ash);font-weight:600}"
             ".btn{display:inline-block;margin-top:70px;background:var(--ember);color:#160905;font-weight:700;font-size:64px;border-radius:999px;padding:30px 78px}")
    return _page(1080, 1920, body, gx, gy).replace("{extra}", extra)


def screenshot_many(jobs: list[tuple[str, Path, int, int, str]]) -> None:
    """jobs: (html, out_path, width, height, 'jpeg'|'png')."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for src, out, w, h, kind in jobs:
                out.parent.mkdir(parents=True, exist_ok=True)
                page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
                tmp = out.with_suffix(".html")
                tmp.write_text(src, encoding="utf-8")
                page.goto(tmp.resolve().as_uri())
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(250)
                opts = {"path": str(out), "type": kind}
                if kind == "jpeg":
                    opts["quality"] = 92
                page.screenshot(**opts)
                page.close()
                tmp.unlink(missing_ok=True)
        finally:
            browser.close()
