#!/usr/bin/env python3
"""Log in to a job site ONCE; KIRA then reuses that login for auto apply.

    python login_once.py naukri        (also: internshala, foundit, shine)

A normal browser window opens. Log in yourself (password, OTP, captcha: all yours), open any page after login, then come back
to this terminal and press Enter. The browser's saved session (cookies, never your password) is encrypted and sent to KIRA.
Needs KIRA_URL and INGEST_KEY (same values as the GitHub secrets) in your environment, and TOKEN_ENC_KEY set on the Worker.
When a login expires KIRA messages you; just run this again. Remove a login any time: dashboard > Jobs > Auto Apply.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

from kira_http import HEADERS, base_url, explain

LOGIN = {"naukri": "https://www.naukri.com/nlogin/login", "internshala": "https://internshala.com/login/user",
         "foundit": "https://www.foundit.in/rio/login", "shine": "https://www.shine.com/login/"}


def main(argv: list[str]) -> int:
    site = argv[1].lower() if len(argv) > 1 else ""
    if site not in LOGIN:
        print(f"Use: python login_once.py {{{'|'.join(LOGIN)}}}")
        return 2
    if not base_url() or not os.environ.get("INGEST_KEY", "").strip():
        print("Set KIRA_URL and INGEST_KEY first (same values as your GitHub secrets).")
        return 2
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=False)
        context = browser.new_context()
        context.new_page().goto(LOGIN[site])
        input(f"Log in to {site} in the window, then press Enter here... ")
        state = json.dumps(context.storage_state())
        browser.close()
    req = urllib.request.Request(f"{base_url()}/ingest/job-session", json.dumps({"site": site, "state": state}).encode(), method="POST",
                                 headers={**HEADERS, "content-type": "application/json", "x-ingest-key": os.environ["INGEST_KEY"].strip()})
    try:
        ok = json.loads(urllib.request.urlopen(req, timeout=60).read()).get("ok")
    except Exception as e:  # noqa: BLE001
        body = getattr(e, "read", lambda: b"")().decode(errors="ignore")[:300]
        print(f"KIRA refused it: {explain(e)} {body}")
        return 1
    print("Saved. Auto apply will use this login." if ok else "KIRA did not accept the session.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
