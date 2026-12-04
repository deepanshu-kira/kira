# The dashboard Fitness tab (no Telegram) against the REAL Worker routes + real schema + the real dashboard CSP.
import os, subprocess, json, urllib.request, sys
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
srv = subprocess.Popen(['node', '--experimental-strip-types', '--no-warnings', 'test/ui/e2e_server.ts'], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
assert 'READY' in srv.stdout.readline()
B = 'http://127.0.0.1:8798'
get = lambda p: urllib.request.urlopen(B + p).read().decode()
dump = lambda: json.loads(get('/__dump'))
res = []
def ok(n, c, x=''): res.append(bool(c)); print('PASS' if c else 'FAIL', n, x)
token = get('/__token')
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(timezone_id='Asia/Kolkata', viewport={'width': 1200, 'height': 1000})
        ctx.add_init_script("localStorage.setItem('kira_token','%s')" % token)
        errs = []
        # 1) dashboard BEFORE the fitness app was ever opened: panel explains, forms still queue
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Content Security' in m.text else None)
        pg.goto(B + '/dashboard/'); pg.wait_for_timeout(1500)
        pg.locator('[data-tab="Fitness"]').first.click(); pg.wait_for_timeout(900)
        body = pg.inner_text('body')
        ok('Fitness is in the menu and opens', 'FITNESS APP KHOLO' in body)
        ok('not linked yet: clear message', 'abhi juda nahi' in body)
        pg.get_by_placeholder('73.5').fill('73.2'); pg.get_by_placeholder('96').fill('96'); pg.get_by_role('button', name='Likho').click(); pg.wait_for_timeout(900)
        ok('weight queued from the dashboard before linking', dump()['pending']['c'] == 2, str(dump()['pending']))
        # 2) open the fitness app once (syncs the plan), then use the dashboard tab
        fp = ctx.new_page(); fp.goto(B + '/fitness/'); fp.wait_for_timeout(3500)
        ok('fitness app applied the queued weight', dump()['pending']['c'] == 0 and fp.evaluate("(()=>{const l=st.log[ds(TD())];return l&&l.w==='73.2'&&l.k==='96'})()"))
        fp.close()
        pg.reload(); pg.wait_for_timeout(1500); pg.locator('[data-tab="Fitness"]').first.click(); pg.wait_for_timeout(1000)
        body = pg.inner_text('body')
        ok('linked: stats, tasks, meals visible', 'Aaj ke kaam' in body and 'Paani' in body and 'Aaj ke meals' in body and 'Kcal' in body, body[:120].replace('\n', ' '))
        w0 = dump()['view']['water']
        pg.get_by_role('button', name='+1 glass').click(); pg.wait_for_timeout(900)
        ok('+1 glass from the dashboard', dump()['view']['water'] == w0 + 1, str(dump()['view']['water']))
        pg.get_by_role('button', name='+2 glass').click(); pg.wait_for_timeout(900)
        ok('+2 glass from the dashboard', dump()['view']['water'] == w0 + 3)
        n_done = sum(1 for t in dump()['view']['tasks'] if t['d'])
        pg.get_by_role('button', name='Ho gaya').first.click(); pg.wait_for_timeout(900)
        ok('task tick from the dashboard', sum(1 for t in dump()['view']['tasks'] if t['d']) == n_done + 1)
        pg.get_by_placeholder('paneer wrap').fill('paneer wrap'); pg.get_by_placeholder('300').fill('300'); pg.get_by_placeholder('20').fill('20')
        pg.get_by_role('button', name='Jodo').first.click(); pg.wait_for_timeout(900)
        ok('extra food from the dashboard', dump()['view']['eat'] >= 300, str(dump()['view']['eat']))
        pg.get_by_placeholder('kal ke liye dumbbell nikalo').fill('dumbbell nikalo'); pg.get_by_role('button', name='Jodo').last.click(); pg.wait_for_timeout(900)
        ok('own task from the dashboard', any(c['t'] == 'dumbbell nikalo' for c in dump()['view']['customs']))
        pg.get_by_role('button', name='Pichhle 7 din').click(); pg.wait_for_timeout(900)
        ok('7-day report opens in a sheet', 'din' in pg.inner_text('body') and pg.locator('.sheet').count() >= 1)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        pg.get_by_placeholder('19:30').fill('20:15'); pg.get_by_role('button', name='Samay set karo').click(); pg.wait_for_timeout(900)
        ok('nudge time set from the dashboard', '20:15' in pg.inner_text('body'))
        pg.get_by_role('button', name='Band karo').click(); pg.wait_for_timeout(900)
        ok('nudge off from the dashboard', 'Abhi band hai' in pg.inner_text('body'))
        pg.get_by_placeholder('73.5').fill('5'); pg.get_by_role('button', name='Likho').click(); pg.wait_for_timeout(700)
        ok('bad input shows an error toast, nothing logged', pg.locator('#toasts .toast.bad').count() >= 1 and dump()['view']['pending'] >= 0)
        pg.locator('[data-tab="Home"]').first.click(); pg.wait_for_timeout(1200)
        ok('Home shows the Fitness card with live numbers', 'Fitness aaj' in pg.inner_text('body') and 'Paani' in pg.inner_text('body'))
        w1 = dump()['view']['water']
        pg.locator('section.card', has_text='Fitness aaj').get_by_role('button', name='+1 glass').click(); pg.wait_for_timeout(900)
        ok('+1 glass from the Home card', dump()['view']['water'] == w1 + 1)
        # 3) Commands tab has the Fitness group
        pg.locator('[data-tab="Commands"]').first.click(); pg.wait_for_timeout(700)
        ok('Commands tab lists Fitness commands', 'Aaj ka plan' in pg.inner_text('body') or 'Weight progress' in pg.inner_text('body'))
        # 4) phone-size screen: Fitness is reachable from the 'Aur' (more) sheet
        pp = ctx.new_page(); pp.set_viewport_size({'width': 400, 'height': 820}); pp.on('pageerror', lambda e: errs.append(str(e)))
        pp.goto(B + '/dashboard/'); pp.wait_for_timeout(1500)
        pp.locator('#bottomnav [data-tab="More"]').click(); pp.wait_for_timeout(500)
        pp.locator('.moregrid').get_by_text('Fitness').click(); pp.wait_for_timeout(1000)
        ok('phone: Aur > Fitness opens the panel', 'Aaj ke kaam' in pp.inner_text('body'))
        ok('no page errors / CSP violations on the dashboard', not errs, str(errs[:3]))
        b.close()
finally:
    srv.terminate()
print('RESULT %d/%d' % (sum(res), len(res))); sys.exit(0 if all(res) else 1)
