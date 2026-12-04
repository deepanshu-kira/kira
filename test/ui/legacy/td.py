import json
from playwright.sync_api import sync_playwright
exec(open('ui.py').read().split("sch=")[0])
ok=True
def ck(m,c,x=''):
    global ok;print(('PASS ' if c else 'FAIL ')+m,'' if c else x);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.clock.install(time='2026-10-12T18:05:00+05:30');pg.add_init_script("window.open=()=>null")
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(400)
  for t in ['today','ex','kc','trv']:
    pg.evaluate("setTab('%s')"%t);ck(t+': no button on today',pg.locator('[data-td]').count()==0)
    pg.click('[data-nx="-1"]');pg.click('[data-nx="-1"]');ck(t+': button after navigating away',pg.locator('[data-td]').count()==1 and pg.evaluate("sel")=='2026-10-10')
    h=pg.evaluate("document.querySelector('[data-td]').getBoundingClientRect().height");ck(t+': target >=44px',h>=44,h)
    pg.click('[data-td]');ck(t+': returns to today staying on tab',pg.evaluate("[sel,tab]")==['2026-10-12',t] and pg.locator('[data-td]').count()==0,pg.evaluate("[sel,tab]"))
  ck('no errors',not er,er)
  pg.evaluate("setTab('today')");pg.click('[data-nx="1"]');pg.screenshot(path='td.png')
print('ALL OK' if ok else 'FAILED')
