# Real page + real Worker routes + real schema in one process. Needs: npm i, playwright + chromium. Run: python3 test/ui/fitness_e2e.py
import os, subprocess, time, json, urllib.request, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen(['node', '--experimental-strip-types', '--no-warnings', 'test/ui/e2e_server.ts'], cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
assert 'READY' in srv.stdout.readline()
B = 'http://127.0.0.1:8798'
get = lambda p: urllib.request.urlopen(B + p).read().decode()
dump = lambda: json.loads(get('/__dump'))
cmd = lambda t: get('/__cmd?text=' + urllib.request.quote(t))
res = []
def ok(n, c, x=''): res.append(bool(c)); print('PASS' if c else 'FAIL', n, x)
token = get('/__token')
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(timezone_id='Asia/Kolkata', viewport={'width': 400, 'height': 820})
        ctx.add_init_script("localStorage.setItem('kira_token','%s')" % token)
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Content Security' in m.text else None)
        pg.goto(B + '/fitness/'); pg.wait_for_timeout(2500)
        d = dump()
        ok('E2E: first sync stored state and plan in the real DB', d['row'] and d['row']['n'] > 100 and d['row']['pn'] > 500, str(d['row']))
        ok('E2E: dayView sees today plan from the page export', d['view'] and d['view']['hasPlan'] and len(d['view']['tasks']) >= 4, str(d['view'] and len(d['view']['tasks'])))
        print(cmd('/fit').split('\n')[0:3])
        # KIRA logs by Telegram-style commands; the page applies them
        w0 = pg.evaluate("st.water[ds(TD())]||0")
        print(cmd('/water 2')); print(cmd('/ate 300 paneer wrap p20')); print(cmd('/weight 72.4 kamar 95')); print(cmd('/ftask dumbbell nikalo'))
        tid = pg.evaluate("tasks(ds(TD())).find(x=>x.id==='wa')?'wa':tasks(ds(TD()))[0].id"); print(cmd('/fdone ' + tid))
        ok('E2E: 6 ops pending (water, food, weight, waist, task, custom) before the page polls', dump()['pending']['c'] == 6, str(dump()['pending']))
        v = dump()['view']; ok('E2E: KIRA already shows them (overlay)', v['water'] == w0 + 2 and v['eat'] >= 300, f"water={v['water']} eat={v['eat']}")
        pg.evaluate("cloudTick()"); pg.wait_for_timeout(3200)
        ok('E2E: page applied water/food/weight/custom/task', pg.evaluate("(()=>{const s=ds(TD());return (st.water[s]||0)==%d&&(st.extra[s]||[]).some(x=>x.n==='paneer wrap'&&x.k===300&&x.p===20)&&st.log[s]&&st.log[s].w==='72.4'&&st.log[s].k==='95'&&(st.custom[s]||[]).some(x=>x.t==='dumbbell nikalo')&&!!(st.done[s]||{})['%s']})()" % (w0 + 2, tid)))
        d = dump(); ok('E2E: ops acknowledged in the DB, none pending', d['pending']['c'] == 0 and d['applied']['c'] == 6, str(d['pending']) + str(d['applied']))
        ok('E2E: pushed state matches (no double counting)', d['view']['water'] == w0 + 2 and d['view']['pending'] == 0 and d['view']['eat'] >= 300 and d['view']['eat'] < 3000, f"water={d['view']['water']} eat={d['view']['eat']}")
        t = cmd('/fit'); ok('E2E: /fit text reflects the applied entries', 'Kaam 1/' in t or 'Kaam 2/' in t, t.split('\n')[1] if '\n' in t else t)
        # user ticks something in the app -> server sees it after the next push
        pg.evaluate("(()=>{const s=ds(TD());(st.done[s]=st.done[s]||{}).pr=true;save()})()"); pg.wait_for_timeout(2600)
        ok('E2E: change made in the app reaches the server', dump()['view']['tasks'] and any(x['id'] == 'pr' and x['d'] for x in dump()['view']['tasks']))
        # app closed for a while: ops queue, then page opens fresh and applies on init
        pg.close(); print(cmd('/water 1'))
        pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e))); pg2.goto(B + '/fitness/'); pg2.wait_for_timeout(3500)
        ok('E2E: ops queued while the app was closed are applied on next open', dump()['pending']['c'] == 0 and pg2.evaluate("st.water[ds(TD())]") == w0 + 3, str(dump()['pending']))
        ok('E2E: no page errors / CSP violations', not errs, str(errs[:3]))
        b.close()
finally:
    srv.terminate()
print('RESULT %d/%d' % (sum(res), len(res))); sys.exit(0 if all(res) else 1)
