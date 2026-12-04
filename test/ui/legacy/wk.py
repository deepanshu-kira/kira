import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
done={'2026-10-%02d'%d:{'wo':True} for d in (5,7,9)}
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':done,'water':{'2026-10-06':12,'2026-10-08':13},'custom':{},'log':{'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':96.5,'w':73}},'mdt':[{'d':'2026-10-08','n':'m1','s':900}],'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
ok=True
def chk(c,m):
    global ok
    print(('PASS ' if c else 'FAIL ')+m);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch()
  for day,exp in (('2026-10-11T10:00:00+05:30',True),('2026-10-10T10:00:00+05:30',False)):
    pg=b.new_page(viewport={'width':390,'height':844});errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.clock.install(time=day)
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
    t=pg.inner_text('#v');has='इस हफ़्ते का रिव्यू' in t
    chk(has==exp,day[:10]+' card shown=%s'%has);chk(not errs,'no errors');chk('NaN' not in t and 'undefined' not in t,'no NaN')
    if exp:
      print(t[t.index('इस हफ़्ते का रिव्यू'):][:260].replace('\n',' | '))
      chk('1.5' in t,'waist delta 1.5');chk('वर्कआउट' in t,'workout line')
      chk(not pg.evaluate("document.documentElement.scrollWidth>innerWidth+2"),'no h-scroll')
      pg.screenshot(path='wk.png',clip={'x':0,'y':0,'width':390,'height':844})
  b.close()
print('ALL OK' if ok else 'FAILED')
