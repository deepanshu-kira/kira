import json
from playwright.sync_api import sync_playwright
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']);c=b.new_context(viewport={'width':390,'height':844});pg=c.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.clock.install(time='2026-10-11T21:10:00+05:30')
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)))
  pg.goto('file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+'');pg.evaluate("setTab('med')");pg.wait_for_timeout(200)
  ck('no card initially',pg.locator('[data-mres]').count()==0)
  pg.evaluate("msStart('m3');msNext()");pg.clock.run_for(9000);pg.wait_for_timeout(100)
  ck('saved',pg.evaluate("!!localStorage.getItem('dp1ms')"))
  pg.reload();pg.wait_for_timeout(300);pg.evaluate("setTab('med')");pg.wait_for_timeout(200)
  ck('resume card',pg.locator('[data-mres]').count()==1)
  pg.click('[data-mres]');pg.wait_for_timeout(200)
  ck('resumed step 2',pg.evaluate("MS&&MS.i===1&&MS.left>0&&MS.left<=MED.m3.steps[1].sec"),pg.evaluate("MS&&[MS.i,MS.left]"))
  pg.click('[data-mx="1"]');pg.wait_for_timeout(100)
  ck('cleared on stop',pg.evaluate("localStorage.getItem('dp1ms')")is None)
  pg.evaluate("localStorage.setItem('dp1ms','{bad')");pg.evaluate("render()")
  pg.evaluate("localStorage.setItem('dp1ms',JSON.stringify({id:'zz',i:0,left:5,t:Date.now()}))");pg.evaluate("render()")
  ck('bad ignored',pg.locator('[data-mres]').count()==0)
  ck('no errors',not er,er)
print(sum(r),'/',len(r))
