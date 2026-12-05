# Dashboard Home "Aaj ka plan" card in real Chromium with the real dashboard CSP and a mock /app/today. Needs: pip install playwright && playwright install chromium
import os, re, json, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
PUB = os.path.join(ROOT, 'public')
CSP = re.search(r'/dashboard/\*\n\s+Content-Security-Policy: (.+)', open(os.path.join(PUB, '_headers')).read()).group(1).strip()
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}
FULL = {'day': '2026-12-05', 'label': 'Sat 5 Dec', 'calendar': {'status': 'ok', 'events': ['10:00 Standup', '16:30 Dentist']},
  'reminders': [{'id': 1, 'text': 'Chai peena', 'time': '9:00 am', 'past': True}, {'id': 2, 'text': 'Meeting', 'time': '3:00 pm', 'past': False}],
  'next': {'text': 'Meeting', 'time': '3:00 pm'},
  'tasks': [{'id': 7, 'title': 'Bijli ka bill', 'due': '2026-12-03', 'overdue': True, 'urgent': False}, {'id': 8, 'title': '<img src=x onerror=window.__xss=1>', 'due': None, 'overdue': False, 'urgent': True}],
  'habitsPending': ['walk'], 'habitsTotal': 2, 'birthdays': [{'name': 'Mummy', 'days': 1, 'turns': 55}], 'cardsDue': 3, 'spend': {'today': 120, 'month': 2500, 'budget': 10000}}
EMPTY = {'day': '2026-12-05', 'label': 'Sat 5 Dec', 'calendar': {'status': 'off', 'events': []}, 'reminders': [], 'next': None, 'tasks': [], 'habitsPending': [], 'habitsTotal': 0, 'birthdays': [], 'cardsDue': 0, 'spend': {'today': 0, 'month': 0, 'budget': 0}}
STATE = {'today': FULL, 'code': 200}; DONE = []
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_j(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split('?')[0]
        if p.startswith('/app/'):
            if p == '/app/today': return self.send_j(STATE['today'] if STATE['code'] == 200 else {'error': 'lock'}, STATE['code'])
            if p == '/app/state': return self.send_j({'stopped': False, 'google': 'off', 'time': 'x', 'quota': 0, 'ai': {}, 'pending': [], 'reminders': []})
            if p == '/app/life': return self.send_j({'error': 'lock'}, 403)
            if p == '/app/approvals': return self.send_j({'pending': []})
            if p == '/app/feed': return self.send_j({'items': []})
            return self.send_j({}, 404)
        if p.endswith('/'): p += 'index.html'
        f = os.path.join(PUB, p.lstrip('/'))
        if not os.path.isfile(f): self.send_response(404); self.end_headers(); return
        b = open(f, 'rb').read(); self.send_response(200); self.send_header('content-type', MIME.get(os.path.splitext(f)[1], 'application/octet-stream'))
        if p.startswith('/dashboard/'): self.send_header('Content-Security-Policy', CSP)
        self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get('content-length', 0)); self.rfile.read(n)
        m = re.match(r'/app/life/task/(\d+)/done', self.path)
        if m: DONE.append(int(m.group(1))); STATE['today'] = {**FULL, 'tasks': [t for t in FULL['tasks'] if t['id'] != int(m.group(1))]}; return self.send_j({'ok': True})
        if self.path.startswith('/app/cmd'): return self.send_j({'text': 'Good morning, Boss | Sat 5 Dec\n\n📅 Aaj ka calendar\n10:00 Standup <img src=x onerror=window.__xss=2>'})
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
    def home(wait=1500): pg.goto(B + '/dashboard/'); pg.wait_for_timeout(wait)
    home(); body = pg.inner_text('body')
    ok('card appears on Home', 'Aaj ka plan' in body and 'Sat 5 Dec' in body)
    ok('next reminder highlighted', 'Agla' in body and 'Meeting' in body and '3:00 pm' in body)
    ok('calendar events listed', '10:00 Standup' in body and '16:30 Dentist' in body)
    ok('past reminder still shown, next one not duplicated', 'Chai peena' in body and body.count('Meeting') == 1)
    ok('overdue task flagged', 'Bijli ka bill' in body and 'late' in body)
    ok('habits / birthday / flashcards / spend', 'Habits baaki (1/2)' in body and 'Mummy ka janamdin (55 saal)' in body and 'Flashcards due' in body and 'Aaj ₹120' in body and '₹2500 / ₹10000' in body)
    ok('budget bar is 25%', pg.locator('.progress[role=progressbar]').get_attribute('aria-valuenow') == '25' and 'width:25%' in pg.locator('.progress i').get_attribute('style').replace(' ', ''))
    ok('task text from the server stays text (no script runs)', pg.evaluate('window.__xss') is None and pg.locator('img[src="x"]').count() == 0 and '<img src=x' in body)
    pg.get_by_role('button', name='Subah ka brief dekho').click(); pg.wait_for_timeout(1000)
    sheet = pg.inner_text('body')
    ok('morning brief button shows the brief text (as text, no script)', 'Good morning, Boss | Sat 5 Dec' in sheet and '10:00 Standup <img src=x' in sheet and pg.evaluate('window.__xss') is None)
    pg.get_by_role('button', name='Band karo').click(); pg.wait_for_timeout(300)
    pg.get_by_label('Ho gaya: Bijli ka bill').check(); pg.wait_for_timeout(1500)
    ok('ticking a task posts to the Life route and refreshes the card', DONE == [7] and 'Bijli ka bill' not in pg.inner_text('body'), str(DONE))
    STATE['today'] = EMPTY; home()
    body = pg.inner_text('body')
    ok('empty day: friendly empty state', 'Aaj ka plan' in body and 'Aaj ka din khaali hai' in body)
    ok('calendar off + empty day: no calendar note on an empty card', 'Google connect nahi hai' not in body)
    STATE['today'] = {**EMPTY, 'tasks': [{'id': 9, 'title': 'Ek kaam', 'due': None, 'overdue': False, 'urgent': False}]}; home()
    ok('calendar off + other content: short note at the end', 'Calendar: Google connect nahi hai.' in pg.inner_text('body'))
    STATE['code'] = 403; home()
    ok('locked / error response: no card, Home still works', 'Aaj ka plan' not in pg.inner_text('body') and 'KIRA' in pg.inner_text('body'))
    ok('no CSP violations or page errors', not errs, str(errs)[:200])
    b.close()
print('%d/%d passed' % (sum(res), len(res))); raise SystemExit(0 if all(res) else 1)
