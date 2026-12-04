import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
B={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'Anniversary','tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
with sync_playwright() as p:
    b=p.chromium.launch()
    def new(log,**kw):
        S=dict(B,log=log,**kw);pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time='2026-10-10T10:00:00+05:30')
        pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300);pg.evaluate("setTab('prog')");pg.wait_for_timeout(100);return pg
    pg=new({});ck('0 logs hint','कम से कम 2 बार' in pg.inner_text('body'))
    pg=new({'2026-10-10':{'k':97,'w':74}});ck('1 log hint','कम से कम 2 बार' in pg.inner_text('body'))
    pg=new({'2026-10-08':{'k':97,'w':74},'2026-10-10':{'k':96.5,'w':74}});ck('short span hint','5 दिन का फ़ासला' in pg.inner_text('body'))
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':96.5,'w':73}});f=pg.evaluate("fcData()")
    ck('slope -1.5/wk',abs(f['wk']+1.5)<0.01,f);ck('days to goal 41',f['days']==41,f)
    ck('best ≈ 87.7 cons ≈ 92.1',abs(f['best']-87.7)<.2 and abs(f['cons']-92.1)<.2,f)
    t=pg.inner_text('body');ck('card shows range & goal name','अनुमान: Anniversary तक' in t and '87.7–92.1' in t,t[t.find('अनुमान'):t.find('अनुमान')+200])
    ck('too-fast warning (need>1.5)','तेज़ है' in t or 'तेज़ है' in t or 'असली रफ़्तार से तेज़' in t,t[t.find('🔮'):t.find('🔮')+500])
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':97.8,'w':74}});t=pg.inner_text('body');ck('flat => not-dropping message','घट नहीं रही' in t or 'लक्ष्य के लिए' in t,t[t.find('🔮'):t.find('🔮')+300])
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':99,'w':74}});t=pg.inner_text('body');ck('rising => not-dropping message','घट नहीं रही' in t)
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':97,'w':74}},tw=95);f=pg.evaluate('fcData()');t=pg.inner_text('body');ck('good-chance when both reach','संभावना अच्छी' in t,(f,t[t.find('🔮'):t.find('🔮')+300]))
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':97,'w':74}},tw=94);f=pg.evaluate("fcData()");t=pg.inner_text('body');ck('on-track message when full-rate reaches target','लक्ष्य (94 सेमी) मिल जाएगा' in t,(f,t[t.find('🔮'):t.find('🔮')+400]))
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':'abc','w':74},'2026-09-01':{'k':50,'w':74},'2026-10-12':{'k':24,'w':74}});f=pg.evaluate("fcData()");ck('invalid/pre-start/out-of-range ignored',f['n']==1,f)
    pg=new({'2026-10-03':{'k':98,'w':74},'2026-10-10':{'k':92,'w':74}},goalDate='');t=pg.inner_text('body');ck('no goal => 4 week window','अगले 4 हफ़्ते' in t)
    ck('no NaN/undefined in tab',not any(x in t for x in['NaN','undefined']))
    ck('no errors',not errs,errs);b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
