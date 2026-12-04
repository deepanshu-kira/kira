import json
from playwright.sync_api import sync_playwright
exec(open('ui.py').read().split("sch=")[0])
ok=True
def ck(m,c,x=''):
    global ok;print(('PASS ' if c else 'FAIL ')+m,'' if c else x);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.clock.install(time='2026-10-11T19:43:00+05:30');pg.add_init_script("window.open=()=>null")
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(400)
  pg.evaluate("setTab('prog')")
  n=pg.locator('details.acc').count();ck('prog has 7 accordions',n==7,n)
  ck('all collapsed by default',pg.evaluate("[...document.querySelectorAll('details.acc')].every(d=>!d.open)"))
  ck('titles visible in summary',pg.evaluate("[...document.querySelectorAll('details.acc>summary')].every(s=>s.offsetHeight>=44)"))
  pg.click('details.acc[data-ak="prog|⚙️ सेटिंग"]>summary');ck('click opens',pg.evaluate("document.querySelector('details.acc[data-ak=\"prog|⚙️ सेटिंग\"]').open"))
  pg.evaluate("render()");ck('open state survives re-render',pg.evaluate("document.querySelector('details.acc[data-ak=\"prog|⚙️ सेटिंग\"]').open"))
  pg.evaluate("setTab('today');setTab('prog')");ck('state survives tab switch',pg.evaluate("document.querySelector('details.acc[data-ak=\"prog|⚙️ सेटिंग\"]').open"))
  pg.click('details.acc[data-ak="prog|⚙️ सेटिंग"]>summary');ck('click closes',pg.evaluate("!document.querySelector('details.acc[data-ak=\"prog|⚙️ सेटिंग\"]').open"))
  # keyboard
  pg.focus('details.acc>summary');pg.keyboard.press('Enter');ck('keyboard Enter toggles',pg.evaluate("document.querySelector('details.acc').open"))
  # banner -> backup opens
  pg.evaluate("setTab('today')");
  if pg.locator('[data-bk]').count():
    pg.click('[data-bk]');ck('banner opens backup+data safety',pg.evaluate("tab==='prog'&&['prog|💾 बैकअप / रिस्टोर','prog|🛡️ डेटा सुरक्षा'].every(k=>document.querySelector('details[data-ak=\"'+k+'\"]').open)"))
    ck('backup controls visible',pg.evaluate("[...document.querySelectorAll('details[data-ak=\"prog|💾 बैकअप / रिस्टोर\"] button')].some(b=>b.offsetParent)"))
  else: print('SKIP banner (not shown in this state)')
  # trv: first open, others closed; inner buttons work
  pg.evaluate("setTab('trv')");ck('trv hotel block open, 4 others closed',pg.evaluate("[...document.querySelectorAll('details.acc')].map(d=>d.open).join()")=='true,false,false,false,false',pg.evaluate("[...document.querySelectorAll('details.acc')].map(d=>d.open).join()"))
  pg.evaluate("document.querySelectorAll('details.acc').forEach(d=>d.open=true)");ck('start buttons present inside',pg.locator('details.acc [data-gs],details.acc [data-pl],details.acc button.b').count()>3)
  pg.evaluate("setTab('kc')");ck('kc 2 accordions',pg.locator('details.acc').count()==2)
  pg.evaluate("setTab('today')");ck('today has none',pg.locator('details.acc').count()==0)
  ck('no h-scroll',not pg.evaluate("document.documentElement.scrollWidth>innerWidth+2"));ck('no errors',not er,er)
  pg.evaluate("setTab('prog')");pg.screenshot(path='acc_prog.png')
  b.close()
print('ALL OK' if ok else 'FAILED')
