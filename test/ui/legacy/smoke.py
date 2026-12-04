import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'Anniversary','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c):
    r.append(bool(c));print('PASS' if c else 'FAIL',n)
with sync_playwright() as p:
    b=p.chromium.launch()
    def new(ls=None):
        c=b.new_context(viewport={'width':390,'height':844});pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('dialog',lambda d:d.accept());pg.clock.install(time='2026-10-09T10:00:00+05:30')
        if ls: pg.add_init_script("if(!sessionStorage.__i){sessionStorage.__i=1;"+';'.join(f"localStorage.setItem({json.dumps(k)},{json.dumps(v)})" for k,v in ls.items())+"}")
        pg.goto(URL);pg.wait_for_timeout(300);return c,pg
    c,pg=new({'dp1':json.dumps(S)})
    for t in ['today','cal','ex','trv','kc','timer','prog','today']:
        pg.evaluate(f"setTab('{t}')");pg.wait_for_timeout(120)
        ck('tab '+t+' renders',len(pg.inner_text('body'))>200 and 'errv' not in pg.content()[:0])
    # quit clears
    pg.evaluate("setTab('ex')");pg.locator('[data-pg],[data-sf]').first.click();pg.wait_for_timeout(200);pg.evaluate("savePL()")
    ck('saved',pg.evaluate("!!localStorage.getItem('dp1pl')"))
    pg.evaluate("PL=null,clrPL();render()");ck('quit clears',pg.evaluate("localStorage.getItem('dp1pl')")is None);
    # travel + library resume
    for kind,sel in [('trv','[data-tp]'),('lib','[data-lp]')]:
        pg.evaluate("setTab('%s')"%('trv' if kind=='trv' else 'ex'));pg.wait_for_timeout(150)
        el=pg.locator(sel)
        if el.count()==0: ck(kind+' start btn missing',False);continue
        el.first.evaluate('e=>e.click()');pg.wait_for_timeout(200);pg.evaluate("savePL()");sv=pg.evaluate("localStorage.getItem('dp1pl')");d1=pg.evaluate("localStorage.getItem('dp1')")
        c2,p2=new({'dp1':d1,'dp1pl':sv});ck(kind+' card',p2.locator('[data-rsm]').count()==1)
        p2.click('[data-rsm]');p2.wait_for_timeout(200);ck(kind+' resumed',p2.evaluate("PL&&PL.kind")==kind and p2.evaluate("PL.run")==False);c2.close()
        pg.evaluate("PL=null,clrPL();render()")
    ck('no errors',not errs)
    if errs:print(errs)
    b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
