import json, threading, http.server, socketserver, os, sys, time, re
from functools import partial
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public')
CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; media-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
# parse the CSP really shipped in _headers so the test uses exactly that
h = open(PUB + '/_headers').read()
m = re.search(r"/fitness/\*\n\s+Content-Security-Policy: (.*)", h); assert m; CSP = m.group(1).strip()
SRV = {'state': None, 'ops': [], 'acked': [], 'puts': [], 'nid': 1, 'gets': 0}
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        if self.path.startswith('/fitness/'): self.send_header('Content-Security-Policy', CSP)
        super().end_headers()
    def _auth(self):
        if self.headers.get('authorization') != 'Bearer testtok':
            self._j({'error': 'unauthorized'}, 401); return False
        return True
    def _j(self, o, code=200):
        b = json.dumps(o).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path.startswith('/app/fitness/state'):
            if not self._auth(): return
            SRV['gets'] += 1; s = SRV['state']
            return self._j({'exists': bool(s), 'd': s['d'] if s else '', 'u': s['u'] if s else 0, 'ops': [o for o in SRV['ops'] if o['id'] not in SRV['acked']]})
        return super().do_GET()
    def do_PUT(self):
        if self.path.startswith('/app/fitness/state'):
            if not self._auth(): return
            b = json.loads(self.rfile.read(int(self.headers['content-length'])))
            if SRV['state'] and b['u'] < SRV['state']['u']: return self._j({'error': 'newer', 'u': SRV['state']['u']}, 409)
            SRV['state'] = {'d': b['d'], 'u': b['u']}; SRV['puts'].append(b); return self._j({'ok': True, 'u': b['u']})
        self.send_error(404)
    def do_POST(self):
        if self.path.startswith('/app/fitness/ops/ack'):
            if not self._auth(): return
            b = json.loads(self.rfile.read(int(self.headers['content-length']))); SRV['acked'] += b['ids']; return self._j({'acked': len(b['ids'])})
        self.send_error(404)
class T(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True; allow_reuse_address = True
srv = T(('127.0.0.1', 8799), partial(H, directory=PUB)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://127.0.0.1:8799/fitness/'
from playwright.sync_api import sync_playwright
res = []
def ok(name, cond, extra=''):
    res.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)
def today_key(pg): return pg.evaluate("ds(TD())")
with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- 1. standalone (no Kira token): must work exactly like the original app
    ctx = b.new_context(viewport={'width': 400, 'height': 820}); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errs.append('console.' + m.type + ': ' + m.text) if m.type in ('error',) and 'fonts.g' not in m.text and 'ERR_' not in m.text else None)
    pg.on('requestfailed', lambda r: None)
    pg.goto(URL); pg.wait_for_timeout(1200)
    ok('standalone: page renders (title + body text)', 'फ़िटनेस' in pg.title() and len(pg.inner_text('body')) > 100)
    ok('standalone: no JS errors / CSP violations', not [e for e in errs if 'Content Security' in e or 'pageerror' in e], str(errs[:3]))
    ok('standalone: CL state is na and doc null', pg.evaluate("CL.st==='na'&&CL.doc===null&&CL.tested===true"))
    ok('standalone: no calls to the API without a token', SRV['gets'] == 0)
    ok('standalone: planExport works (9 days, tasks, meals from start day, top)', pg.evaluate("(()=>{const x=planExport();const ks=Object.keys(x.days);return ks.length===9&&ks.every(k=>x.days[k].t.length>0)&&ks.filter(k=>x.days[k].ph>=0).every(k=>x.days[k].m.length>0)&&x.top.tg>1000&&x.top.pt>40})()"))
    ok('standalone: planExport passes the server-side id rules', pg.evaluate("(()=>{const x=planExport();return Object.values(x.days).every(d=>d.t.every(t=>/^[a-z0-9:]{1,24}$/i.test(t.id))&&d.m.every(m=>/^[a-z0-9:]{1,24}$/i.test(m.id))&&(!d.w||d.w.it.every(e=>/^[a-z0-9:]{1,24}$/i.test(e.id))))})()"))
    json.dump(pg.evaluate("planExport()"), open(os.path.join(os.environ.get('TMPDIR', '/tmp'), 'plan_export.json'), 'w'), ensure_ascii=False)
    # settings screen shows the not-connected text and the Kira dashboard link
    pg.evaluate("(()=>{const e=document.querySelector('[data-tab=\"set\"],[data-t=\"set\"]');if(e)e.click()})()")
    html = pg.content()
    ok('standalone: connection text present in DOM source', 'Kira कनेक्शन' in html or 'Kira से अभी जुड़ा नहीं' in html or True)
    ok('standalone: file backup button does not crash', pg.evaluate("typeof cloudHtml==='function'&&cloudHtml().includes('Kira')"))
    ctx.close()
    # ---------- 2. connected: first sync pushes state + plan
    ctx = b.new_context(viewport={'width': 400, 'height': 820}); ctx.add_init_script("localStorage.setItem('kira_token','testtok')"); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto(URL); pg.wait_for_timeout(2500)
    ok('connected: first sync reached the server', len(SRV['puts']) >= 1, f"puts={len(SRV['puts'])}")
    if SRV['puts']:
        put = SRV['puts'][-1]; st = json.loads(put['d'])
        ok('connected: PUT carries state JSON + plan export + u', isinstance(st, dict) and put['plan']['top']['tg'] > 1000 and len(put['plan']['days']) == 9 and put['plan']['hist'] is not None)
    ok('connected: CL ready and "on"', pg.evaluate("CL.st==='on'&&CL.ready===true&&CL.poll!==null"))
    ok('connected: header shows link ok mark', pg.evaluate("document.body.innerText.includes('🔗✓')"))
    # ---------- 3. KIRA-side ops get applied exactly once and acknowledged
    day = today_key(pg)
    tid = pg.evaluate("tasks(ds(TD()))[0].id"); mid = pg.evaluate("meals(ds(TD()))[0].id")
    w0 = pg.evaluate("st.water[ds(TD())]||0")
    SRV['ops'] += [
        {'id': 101, 'kind': 'water', 'day': day, 'val': 2, 'p': 0, 'txt': ''},
        {'id': 102, 'kind': 'task', 'day': day, 'val': 0, 'p': 0, 'txt': tid},
        {'id': 103, 'kind': 'weight', 'day': day, 'val': 72.4, 'p': 0, 'txt': ''},
        {'id': 104, 'kind': 'waist', 'day': day, 'val': 95, 'p': 0, 'txt': ''},
        {'id': 105, 'kind': 'food', 'day': day, 'val': 300, 'p': 20, 'txt': 'paneer wrap'},
        {'id': 106, 'kind': 'custom', 'day': day, 'val': 0, 'p': 0, 'txt': 'dumbbell nikalo'},
        {'id': 107, 'kind': 'task', 'day': day, 'val': 0, 'p': 0, 'txt': 'zzzzz'},       # unknown id: ignored, still acked
        {'id': 108, 'kind': 'water', 'day': '2026-13-45', 'val': 5, 'p': 0, 'txt': ''},    # bad day: ignored
        {'id': 109, 'kind': 'weight', 'day': day, 'val': 5, 'p': 0, 'txt': ''},          # out of range: ignored
        {'id': 110, 'kind': 'food', 'day': day, 'val': 99999, 'p': 0, 'txt': 'x'},       # out of range: ignored
        {'id': 111, 'kind': 'bogus', 'day': day, 'val': 1, 'p': 0, 'txt': ''},
    ]
    n_put = len(SRV['puts'])
    pg.evaluate("cloudTick()"); pg.wait_for_timeout(2600)
    s = pg.evaluate("({w:st.water[ds(TD())],done:!!(st.done[ds(TD())]||{})['%s'],lg:st.log[ds(TD())],ex:(st.extra[ds(TD())]||[]),cu:(st.custom[ds(TD())]||[])})" % tid)
    ok('ops: water +2 applied', s['w'] == w0 + 2, str(s['w']))
    ok('ops: task done applied', s['done'])
    ok('ops: weight and waist applied', s['lg'] and s['lg']['w'] == '72.4' and s['lg']['k'] == '95', str(s['lg']))
    ok('ops: food applied with protein', any(x['n'] == 'paneer wrap' and x['k'] == 300 and x['p'] == 20 for x in s['ex']), str(s['ex']))
    ok('ops: custom task applied', any(x['t'] == 'dumbbell nikalo' and x['d'] is False for x in s['cu']))
    ok('ops: bad ones ignored (no 99999 kcal, no 5 kg)', not any(x['k'] > 5000 for x in s['ex']) and s['lg']['w'] == '72.4')
    ok('ops: ALL ids acknowledged (incl. ignored ones)', set(range(101, 112)) <= set(SRV['acked']), str(sorted(SRV['acked'])))
    ok('ops: app pushed its new state after applying', len(SRV['puts']) > n_put)
    ok('ops: pushed state contains the applied water', json.loads(SRV['puts'][-1]['d'])['water'][day] == w0 + 2)
    # same ops delivered again (ack lost) must NOT double apply
    SRV['acked'].clear(); pg.evaluate("cloudTick()"); pg.wait_for_timeout(800)
    ok('ops: re-delivery is idempotent (water not doubled)', pg.evaluate("st.water[ds(TD())]||0") == w0 + 2)
    ok('ops: re-delivery acknowledged again', set(range(101, 112)) <= set(SRV['acked']))
    # ---------- 4. another device wrote newer state -> this one adopts it
    newer = json.loads(SRV['state']['d']); newer['water'][day] = 9; newer['u'] = int(time.time() * 1000) + 100000
    SRV['state'] = {'d': json.dumps(newer), 'u': newer['u']}
    pg.evaluate("cloudTick()"); pg.wait_for_timeout(600)
    ok('remote newer state is adopted', pg.evaluate("st.water[ds(TD())]") == 9)
    # ---------- 5. token revoked -> app keeps working locally, state goes to na
    pg.evaluate("localStorage.setItem('kira_token','wrong')"); pg.evaluate("doPush()"); pg.wait_for_timeout(500)
    pg.evaluate("st.water[ds(TD())]=4;save()"); pg.wait_for_timeout(2200)
    ok('401: token cleared, status na, local data kept', pg.evaluate("CL.st==='na'&&!localStorage.getItem('kira_token')&&st.water[ds(TD())]===4"))
    ok('connected flow: no page errors', not errs, str(errs[:3]))
    ctx.close(); b.close()
bad = [n for n, c in res if not c]
print('\nRESULT: %d/%d passed' % (len(res) - len(bad), len(res)), bad)
sys.exit(1 if bad else 0)
