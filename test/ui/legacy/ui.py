import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
done={'2026-10-%02d'%d:{'wo':True,'ml':True,'w1':True} for d in (5,7,9)}
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'Anniversary','tw':80,'ht':180,'age':26,'sex':'m','done':done,'water':{'2026-10-09':12,'2026-10-11':5},'custom':{},'log':{'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':96.5,'w':73}},'mdt':[{'d':'2026-10-08','n':'m3','s':300,'r':4}],'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
sch=sys.argv[1] if len(sys.argv)>1 else 'light'
with sync_playwright() as p:
  b=p.chromium.launch();ctx=b.new_context(viewport={'width':390,'height':844},color_scheme=sch);pg=ctx.new_page()
  pg.clock.install(time='2026-10-12T18:05:00+05:30');pg.add_init_script("window.open=()=>null")
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(500)
  for t in ['today','cal','ex','trv','med','kc','timer','prog']:
    pg.evaluate("setTab('%s')"%t);pg.wait_for_timeout(250);pg.screenshot(path=f'ui_{sch}_{t}.png',full_page=True)
  b.close()
