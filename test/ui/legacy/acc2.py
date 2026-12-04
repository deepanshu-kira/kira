import json
from playwright.sync_api import sync_playwright
exec(open('ui.py').read().split("sch=")[0])
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']);pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.clock.install(time='2026-10-12T18:05:00+05:30');pg.add_init_script("window.open=()=>null")
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(400)
  pg.evaluate("setTab('ex')");print('ex accordions:',pg.locator('details.acc').count(),'closed:',pg.evaluate("[...document.querySelectorAll('details.acc')].every(d=>!d.open)"))
  pg.click('details.acc >> nth=0 >> summary');btn=pg.locator('details.acc >> nth=0 >> button.b').first;print('warmup start btn visible:',btn.is_visible(),btn.inner_text()[:30])
  btn.click();pg.wait_for_timeout(300);print('player running:',pg.evaluate("!!PL"),'| accordions during player:',pg.locator('details.acc').count())
  pg.evaluate("PL=null;clrPL();render()");print('back to list, state kept open:',pg.evaluate("document.querySelector('details.acc').open"))
  print('errors:',er)
