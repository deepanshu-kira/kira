import json
from playwright.sync_api import sync_playwright
exec(open('big.test.py').read().split("ok=True")[0])
with sync_playwright() as p:
  b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});pg.add_init_script(MOCK)
  S2=dict(S,start='2025-10-01')
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S2)));pg.goto(URL);pg.wait_for_timeout(300)
  print('today() ms over 370-day plan:',pg.evaluate("(()=>{const t=performance.now();for(let i=0;i<10;i++)today();return (performance.now()-t)/10})()"))
  print('xpInfo ms:',pg.evaluate("(()=>{const t=performance.now();for(let i=0;i<10;i++)xpInfo();return (performance.now()-t)/10})()"))
