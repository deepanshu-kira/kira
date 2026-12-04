import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
with sync_playwright() as p:
    b=p.chromium.launch()
    for sch in ['light','dark']:
        pg=b.new_page(viewport={'width':390,'height':844},color_scheme=sch);pg.clock.install(time='2026-10-09T10:00:00+05:30')
        pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
        r=pg.evaluate("""()=>[...document.querySelectorAll('button,input,[role=tab]')].filter(e=>e.offsetParent).map(e=>{const r=e.getBoundingClientRect();return[e.dataset.sl||e.dataset.en||e.dataset.pas||e.id||e.tagName,Math.round(r.width),Math.round(r.height)]}).filter(a=>a[1]<44||a[2]<44)""")
        print(sch,'small targets:',r[:20],len(r))
    b.close()
