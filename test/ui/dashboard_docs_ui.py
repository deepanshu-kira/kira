# Dashboard Memory tab "Documents" card in real Chromium, with the REAL dashboard CSP from public/_headers (script-src 'self': pdf.js + its worker must load from /dashboard/vendor/).
# A tiny mock of /app/docs (+ the other Memory-tab calls) stands in for the Worker. Needs: pip install playwright reportlab && playwright install chromium
import os, re, json, threading, http.server, socketserver, tempfile
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
PUB = os.path.join(ROOT, 'public')
CSP = re.search(r'/dashboard/\*\n\s+Content-Security-Policy: (.+)', open(os.path.join(PUB, '_headers')).read()).group(1).strip()
DOCS, POSTS = [], []
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_j(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split('?')[0]
        if p.startswith('/app/'):
            if p == '/app/docs': return self.send_j({'items': DOCS})
            if p == '/app/facts': return self.send_j({'items': []})
            if p == '/app/feedback': return self.send_j({'items': [], 'counts': {}})
            return self.send_j({}, 200)
        if p.endswith('/'): p += 'index.html'
        f = os.path.join(PUB, p.lstrip('/'))
        if not os.path.isfile(f): self.send_response(404); self.end_headers(); return
        b = open(f, 'rb').read(); self.send_response(200); self.send_header('content-type', MIME.get(os.path.splitext(f)[1], 'application/octet-stream'))
        if p.startswith('/dashboard/'): self.send_header('Content-Security-Policy', CSP)
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); body = json.loads(self.rfile.read(n) or '{}')
        if self.path == '/app/docs':
            POSTS.append(body)
            if len(body.get('text', '')) < 20: return self.send_j({'error': 'Document mein padhne layak text nahi mila'}, 400)
            d = {'id': len(DOCS) + 1, 'name': body['name'], 'chars': len(body['text']), 'chunks': 1, 'ts': 1}; DOCS.append(d); return self.send_j({'ok': True, 'doc': d})
        self.send_j({})
    def do_DELETE(self):
        m = re.match(r'/app/docs/(\d+)', self.path)
        if m: DOCS[:] = [d for d in DOCS if d['id'] != int(m.group(1))]; return self.send_j({'ok': True})
        self.send_j({})
class S(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
srv = S(('127.0.0.1', 0), H); B = 'http://127.0.0.1:%d' % srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def ok(n, c, x=''): res.append(bool(c)); print('PASS' if c else 'FAIL', n, x)
D = tempfile.mkdtemp()
def mk_pdf(name, pages):
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(os.path.join(D, name))
    for t in pages:
        if t: c.drawString(72, 780, t)
        c.showPage()
    c.save(); return os.path.join(D, name)
pdf = mk_pdf('policy.pdf', ['Leave policy. Every employee gets 24 days of paid leave each year.', 'Travel policy. Hotel limit is 6000 rupees per night.'])
blank = mk_pdf('scan.pdf', [''])
txt = os.path.join(D, 'note.txt'); open(txt, 'w').write('Ye ek chhota note hai jisme gaadi ki service ki date likhi hai.')
bad = os.path.join(D, 'photo.png'); open(bad, 'wb').write(b'\x89PNG\r\n')
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1200, 'height': 1000})
    ctx.add_init_script("localStorage.setItem('kira_token','x')")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + '/dashboard/'); pg.wait_for_timeout(1200)
    pg.locator('[data-tab="Memory"]').first.click(); pg.wait_for_timeout(900)
    ok('Documents card shows with 0 docs', 'Documents (0)' in pg.inner_text('body'))
    def add(path, wait=2500):
        pg.set_input_files('input[aria-label="Document chuno"]', path); pg.get_by_role('button', name='Document jodo').click(); pg.wait_for_timeout(wait)
    add(pdf, 4000)
    ok('PDF text extracted in the browser and posted', len(POSTS) == 1 and 'paid leave' in POSTS[0]['text'] and 'Hotel limit' in POSTS[0]['text'] and POSTS[0]['name'] == 'policy', str(POSTS)[:160])
    ok('both pages arrive in order', POSTS and POSTS[0]['text'].index('Leave policy') < POSTS[0]['text'].index('Travel policy'))
    ok('card now lists it', 'Documents (1)' in pg.inner_text('body') and 'policy' in pg.inner_text('body'))
    add(txt)
    ok('.txt file is posted as text', len(POSTS) == 2 and 'gaadi ki service' in POSTS[1]['text'])
    n = len(POSTS); add(blank, 3500)
    ok('scanned/blank PDF: clear message, nothing posted', len(POSTS) == n and pg.locator('#toasts .toast.bad').count() >= 1 and 'text nahi mila' in pg.inner_text('#toasts'))
    n = len(POSTS); add(bad, 800)
    ok('unsupported file type is refused before upload', len(POSTS) == n and 'Sirf PDF' in pg.inner_text('#toasts'))
    pg.get_by_role('button', name='Hatao').first.click(); pg.wait_for_timeout(500)
    pg.get_by_role('button', name='Haan, karo').click(); pg.wait_for_timeout(900)
    ok('delete works and the card refreshes', len(DOCS) == 1 and 'Documents (1)' in pg.inner_text('body'))
    csp = [e for e in errs if 'Content Security' in e or 'Refused' in e]
    ok('no CSP violations (pdf.js module + worker run under script-src self)', not csp, str(csp)[:200])
    ok('no page errors', not [e for e in errs if 'Failed to load resource' not in e and 'Content Security' not in e], str(errs)[:200])
    b.close()
print('%d/%d passed' % (sum(res), len(res))); raise SystemExit(0 if all(res) else 1)
