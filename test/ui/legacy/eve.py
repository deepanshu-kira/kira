import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
with sync_playwright() as p:
    b=p.chromium.launch()
    def new(t):
        pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time=t)
        pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300);return pg
    pg=new('2026-10-10T10:00:00+05:30');ck('hidden in the morning','आज का सार' not in pg.inner_text('body'))
    pg=new('2026-10-10T21:00:00+05:30');t=pg.inner_text('body')
    ck('shown at 9pm','आज का सार' in t and 'कल की तैयारी' in t,t[:300])
    ck('tomorrow date is Sunday 11 Oct','रविवार, 11 अक्टूबर' in t)
    ck('buttons present',pg.locator('[data-nx="1"]').count()>=2 and pg.locator('.card [data-ms="m2"]').count()==1)
    pg.locator('.card [data-ms="m2"]').first.click();pg.wait_for_timeout(200);ck('nidra button starts session',pg.evaluate("MS&&MS.id")=='m2')
    pg.evaluate("msStop()")
    ck('not shown on other days (prev day)',pg.evaluate("sel='2026-10-09';render();document.body.innerText.includes('आज का सार')")==False)
    bad=pg.evaluate("""()=>{const o=[];const d0=new Date(2026,9,1);for(let i=0;i<75;i++){const d=new Date(d0);d.setDate(d.getDate()+i);const k=ds(d);for(const m of ['home','road','hotel']){if(m==='home')delete st.md[ds(new Date(d.getTime()+864e5))];else st.md[ds(new Date(d.getTime()+864e5))]=m;
      const h=eveCard(k,21,k);if(pd(k)>=ST0()){if(!h||/NaN|undefined|\\[object/.test(h))o.push(k+' '+m)}else if(h)o.push(k+' pre')}}return o.slice(0,10)}""")
    ck('75 days x modes render clean',bad==[],bad)
    pg.evaluate("sel=ds(new Date());render()");ck('no errors',not errs,errs)
    b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
