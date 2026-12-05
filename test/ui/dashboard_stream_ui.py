# Dashboard Chat: word-by-word answers (v4.9) in real Chromium with the real dashboard CSP and a mock /app/chat/stream (server-sent events).
# Checks: text appears before the stream ends, a `reset` clears it, server text stays text, the formatted final answer replaces the live text,
# an old-style stream (no deltas) still works. Needs: pip install playwright && playwright install chromium
import os, re, json, time, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
PUB = os.path.join(ROOT, 'public')
CSP = re.search(r'/dashboard/\*\n\s+Content-Security-Policy: (.+)', open(os.path.join(PUB, '_headers')).read()).group(1).strip()
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}
TURN = {'n': 0}
def ev(name, data): return ('event: %s\ndata: %s\n\n' % (name, json.dumps(data))).encode()
SCRIPTS = {
  1: [('status', {'type': 'think', 'step': 0}), 0.2, ('delta', {'t': 'Namaste '}), ('delta', {'t': 'Boss, '}), 1.8, ('delta', {'t': 'kaise ho?'}),
      ('final', {'say': 'Namaste Boss, **kaise** ho?', 'spoken': '', 'pending': [], 'meta': {}})],
  2: [('delta', {'t': 'galat shabd '}), 1.2, ('reset', {}), ('delta', {'t': 'sahi jawab <img src=x onerror=window.__xss=1>'}), 1.8,
      ('final', {'say': 'sahi jawab <img src=x onerror=window.__xss=1>', 'spoken': '', 'pending': [], 'meta': {}})],
  3: [('status', {'type': 'tool', 'name': 'get_time'}), 0.3, ('final', {'say': 'Abhi 5 baje hain.', 'spoken': '', 'pending': [], 'meta': {}})],
}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_j(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split('?')[0]
        if p.startswith('/app/'):
            if p == '/app/state': return self.send_j({'stopped': False, 'google': 'off', 'time': 'x', 'quota': 0, 'ai': {}, 'pending': [], 'reminders': []})
            if p == '/app/approvals': return self.send_j({'pending': []})
            if p == '/app/feed': return self.send_j({'items': []})
            return self.send_j({'error': 'lock'}, 403)
        if p.endswith('/'): p += 'index.html'
        f = os.path.join(PUB, p.lstrip('/'))
        if not os.path.isfile(f): self.send_response(404); self.end_headers(); return
        b = open(f, 'rb').read(); self.send_response(200); self.send_header('content-type', MIME.get(os.path.splitext(f)[1], 'application/octet-stream'))
        if p.startswith('/dashboard/'): self.send_header('Content-Security-Policy', CSP)
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); self.rfile.read(n)
        if self.path.startswith('/app/chat/stream'):
            TURN['n'] += 1
            self.send_response(200); self.send_header('content-type', 'text/event-stream; charset=utf-8'); self.send_header('cache-control', 'no-store'); self.end_headers()
            for step in SCRIPTS[TURN['n']]:
                if isinstance(step, float): time.sleep(step); continue
                self.wfile.write(ev(*step)); self.wfile.flush()
            return
        if self.path.startswith('/app/tts'): self.send_response(204); self.end_headers(); return
        self.send_j({})
class S(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
srv = S(('127.0.0.1', 0), H); B = 'http://127.0.0.1:%d' % srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def ok(n, c, x=''): res.append(bool(c)); print('PASS' if c else 'FAIL', n, x)
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 420, 'height': 900})
    ctx.add_init_script("localStorage.setItem('kira_token','x')")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Content Security' in m.text else None)
    pg.goto(B + '/dashboard/#Chat'); pg.wait_for_timeout(1500)
    box = pg.get_by_label('Message likho')
    def ask(t): box.fill(t); pg.get_by_label('Bhejo').click()
    # turn 1: pieces arrive while the stream is still open
    ask('hello'); pg.wait_for_timeout(900)
    live = pg.locator('.live').last.inner_text() if pg.locator('.live').count() else ''
    ok('first words show before the answer is finished', 'Namaste Boss,' in live and 'kaise' not in live, repr(live))
    ok('thinking dots are hidden once words arrive', not pg.locator('.dots').last.is_visible())
    pg.wait_for_timeout(2300)
    last = pg.locator('.b.ai').last
    ok('final answer replaces the live text and is formatted (bold)', pg.locator('.live').count() == 0 and last.locator('strong').inner_text() == 'kaise' and last.inner_text().count('Namaste') == 1, last.inner_text())
    # turn 2: reset wipes the pieces that were already shown
    ask('dobara'); pg.wait_for_timeout(500)
    ok('turn 2 first pieces visible', 'galat shabd' in pg.locator('.live').last.inner_text())
    pg.wait_for_timeout(1300)
    live2 = pg.locator('.live').last.inner_text()
    ok('reset event clears the earlier pieces', 'galat shabd' not in live2 and 'sahi jawab' in live2, repr(live2))
    ok('server text stays text (no script, no image element)', pg.evaluate('window.__xss') is None and pg.locator('.live img').count() == 0 and '<img src=x' in live2)
    pg.wait_for_timeout(2200)
    ok('turn 2 final shown once, as text', pg.locator('.b.ai').last.inner_text().count('sahi jawab') == 1 and pg.locator('.b.ai').last.locator('img').count() == 0 and pg.evaluate('window.__xss') is None)
    # turn 3: an old-style stream with no deltas still works
    ask('time?'); pg.wait_for_timeout(1500)
    ok('stream without deltas still ends with the answer', 'Abhi 5 baje hain.' in pg.locator('.b.ai').last.inner_text())
    ok('no CSP violations or page errors', not errs, str(errs)[:200])
    b.close()
print('%d/%d passed' % (sum(res), len(res))); raise SystemExit(0 if all(res) else 1)
