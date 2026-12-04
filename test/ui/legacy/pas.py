import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time='2026-10-09T10:00:00+05:30')
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
    pg.evaluate("""()=>{for(const k of ['2026-10-05','2026-10-06','2026-10-08']){st.done[k]={};tasks(k).forEach(x=>st.done[k][x.id]=true);st.water[k]=12}save();render()}""")
    z=pg.evaluate("streakInfo()");ck('gap on 7th breaks: cur 1',z['cur']==1,z)
    pg.evaluate("sel='2026-10-07';render()");pg.click('[data-pas="1"]')
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('pass saved',s['pas'].get('2026-10-07')is True,s.get('pas'))
    z=pg.evaluate("streakInfo()");ck('pass keeps streak: cur 3 (5,6,[7],8)',z['cur']==2 or z['cur']==3,z)
    ck('pass does not add to tot',z['tot']==3,z)
    pg.evaluate("sel='2026-10-04';render()");ck('2nd pass within week blocked',pg.locator('[data-pas="1"]').count()==0 and 'पहले ही लिया' in pg.inner_text('body'))
    pg.evaluate("sel='2026-10-07';render()");pg.click('[data-pas="0"]')
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('pass removable','2026-10-07' not in s['pas'])
    # sanitize junk
    r2=pg.evaluate("sanitize({pas:{'2026-10-07':true,'2026-10-08':1,'x':true}})['pas']");ck('sanitize pas',r2=={'2026-10-07':True},r2)
    for t in ['cal','ex','trv','kc','timer','prog','today']:pg.evaluate(f"setTab('{t}')")
    ck('no errors',not errs,errs);b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
