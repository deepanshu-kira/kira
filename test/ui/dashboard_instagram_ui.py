# Dashboard Instagram tab in real Chromium, with the REAL dashboard CSP from public/_headers. A tiny mock of /app/ig/* stands in for the Worker (Meta is never called).
# Needs: pip install playwright && playwright install chromium
import os, re, json, threading, http.server, socketserver
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
PUB = os.path.join(ROOT, 'public')
CSP = re.search(r'/dashboard/\*\n\s+Content-Security-Policy: (.+)', open(os.path.join(PUB, '_headers')).read()).group(1).strip()
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}
ST = {'connected': False, 'posts': [], 'rules': [], 'reply': False, 'hide': False, 'calls': []}
EVIL = '<img src=x onerror="window.__pwned=1"> price kya hai'
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_j(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        u = urlparse(self.path); p = u.path
        if p.startswith('/app/'):
            if p == '/app/ig/status': return self.send_j({'oauth': True, 'paste': True, 'connected': ST['connected'], 'bad': False, 'username': 'boss_insta'})
            if p == '/app/ig/overview': return self.send_j({'connected': True, 'profile': {'username': 'boss_insta', 'name': 'Boss', 'bio': 'anime + life', 'followers': 12345, 'follows': 10, 'posts': 30}, 'insights': {'reach': 900, 'views': 4000}, 'media': [{'id': '17900000000009001', 'caption': 'Pehli post', 'type': 'IMAGE', 'product': 'FEED', 'ts': 1, 'likes': 5, 'comments': 1, 'link': 'https://www.instagram.com/p/x/'}], 'at': 1})
            if p == '/app/ig/posts': return self.send_j({'items': ST['posts']})
            if p == '/app/ig/comments': return self.send_j({'items': [{'id': '17900000000001001', 'text': EVIL, 'username': 'riya', 'ts': 1, 'likes': 0, 'hidden': False, 'replied': False}]})
            if p == '/app/ig/auto': return self.send_j({'reply': ST['reply'], 'hide': ST['hide'], 'cap': 30, 'rules': ST['rules']})
            if p == '/app/ig/insights': return self.send_j({'insights': {'reach': 321}})
            return self.send_j({}, 200)
        if p.endswith('/'): p += 'index.html'
        f = os.path.join(PUB, p.lstrip('/'))
        if not os.path.isfile(f): self.send_response(404); self.end_headers(); return
        b = open(f, 'rb').read(); self.send_response(200); self.send_header('content-type', MIME.get(os.path.splitext(f)[1], 'application/octet-stream'))
        if p.startswith('/dashboard/'): self.send_header('Content-Security-Policy', CSP)
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); body = json.loads(self.rfile.read(n) or '{}'); ST['calls'].append((self.path, body))
        if self.path == '/app/ig/token': ST['connected'] = True; return self.send_j({'ok': True, 'username': 'boss_insta'})
        if self.path == '/app/ig/connect-start': return self.send_j({'url': 'https://www.instagram.com/oauth/authorize?x=1'})
        if self.path == '/app/ig/post':
            ST['posts'].insert(0, {'id': 1, 'kind': body['kind'], 'caption': body['caption'], 'status': 'queued', 'run_at': 9999999999999}); return self.send_j({'ok': True, 'id': 1, 'status': 'queued', 'message': 'Schedule ho gayi.'})
        if self.path == '/app/ig/post-cancel': ST['posts'][:] = []; return self.send_j({'ok': True})
        if self.path == '/app/ig/rule-add': ST['rules'].append({'id': 1, 'words': body['words'], 'reply': body['reply'], 'active': 1, 'hits': 0}); return self.send_j({'ok': True, 'id': 1})
        if self.path == '/app/ig/auto': ST[body['what']] = body['on']; return self.send_j({'ok': True})
        if self.path == '/app/ig/comment-act': return self.send_j({'ok': True})
        self.send_j({})
class S(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
srv = S(('127.0.0.1', 0), H); B = 'http://127.0.0.1:%d' % srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def ok(n, c, x=''): res.append(bool(c)); print('PASS' if c else 'FAIL', n, x)
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1200, 'height': 1400})
    ctx.add_init_script("localStorage.setItem('kira_token','x')")
    pg = ctx.new_page(); errs = []; dialogs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
    pg.goto(B + '/dashboard/'); pg.wait_for_timeout(1200)
    ok('Instagram is in the menu', pg.locator('[data-tab="Instagram"]').count() >= 1)
    pg.locator('[data-tab="Instagram"]').first.click(); pg.wait_for_timeout(900)
    t = pg.inner_text('body')
    ok('not connected: connect card with token box and login button', 'Instagram jodo' in t and pg.locator('input[aria-label="Instagram access token"]').count() == 1 and pg.get_by_role('button', name='Instagram se login').count() == 1)
    pg.fill('input[aria-label="Instagram access token"]', 'IGAAtesttokentesttokentesttoken1234'); pg.get_by_role('button', name='Token se jodo').click(); pg.wait_for_timeout(1500)
    t = pg.inner_text('body')
    ok('token paste connects and the account screen opens', '@boss_insta' in t and '12,345' in t and 'Followers' in t, t[:200])
    ok('token box is gone after connecting (never kept on screen)', pg.locator('input[aria-label="Instagram access token"]').count() == 0)
    ok('composer, queue, latest posts and auto-reply cards show', all(x in t for x in ['Nayi post / Reel', 'Queue', 'Latest posts', 'Automatic comment reply']))
    pg.fill('textarea[aria-label="Media links"]', 'https://example.com/p.jpg'); pg.fill('textarea[aria-label="Caption"]', 'Mast din #life')
    pg.fill('input[aria-label="Kab post karni hai"]', '2030-01-01T10:00'); pg.get_by_role('button', name='Post karo').click(); pg.wait_for_timeout(1200)
    call = [c for c in ST['calls'] if c[0] == '/app/ig/post']
    ok('post needs Boss\'s confirm dialog that shows the exact caption', dialogs and 'Mast din #life' in dialogs[-1] and 'sabko dikhegi' in dialogs[-1], str(dialogs)[:160])
    ok('post sent with confirm:true and an ISO time', call and call[-1][1]['confirm'] is True and call[-1][1]['when'].startswith('2030-01-01T'), str(call)[:200])
    ok('queue shows the scheduled post and the form is cleared', 'Mast din #life' in pg.inner_text('body') and pg.input_value('textarea[aria-label="Caption"]') == '')
    pg.get_by_role('button', name='Comments').first.click(); pg.wait_for_timeout(900)
    ok('stranger comment is shown as plain text, never run as markup', '<img src=x' in pg.inner_text('body') and pg.evaluate('window.__pwned') is None and pg.locator('img[src="x"]').count() == 0)
    pg.fill('input[aria-label="Reply"]', 'Thanks!'); n = len(dialogs); pg.get_by_role('button', name='Reply', exact=True).first.click(); pg.wait_for_timeout(900)
    act = [c for c in ST['calls'] if c[0] == '/app/ig/comment-act']
    ok('reply asks first, then sends confirm:true', len(dialogs) == n + 1 and act and act[-1][1]['action'] == 'reply' and act[-1][1]['confirm'] is True)
    pg.fill('input[aria-label="Comment mein ye shabd ho to"]', 'price, rate'); pg.fill('textarea[aria-label="Jawab"]', 'Hi {name}!'); pg.get_by_role('button', name='Rule jodo').click(); pg.wait_for_timeout(1200)
    ok('rule is added and listed', ST['rules'] and 'price, rate' in pg.inner_text('body') and 'Rules (1/30)' in pg.inner_text('body'))
    sw = pg.locator('button.switch').first; sw.click(); pg.wait_for_timeout(700)
    ok('auto-reply switch saves to the server and turns on', ST['reply'] is True and 'on' in (sw.get_attribute('class') or ''))
    if os.environ.get('SHOT'): pg.screenshot(path=os.environ['SHOT'], full_page=True)
    csp = [e for e in errs if 'Content Security' in e or 'Refused' in e]
    ok('no CSP violations', not csp, str(csp)[:200])
    ok('no page errors', not [e for e in errs if 'Failed to load resource' not in e and 'Content Security' not in e], str(errs)[:300])
    b.close()
print('%d/%d passed' % (sum(res), len(res))); raise SystemExit(0 if all(res) else 1)
