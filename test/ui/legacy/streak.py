import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time='2026-10-09T10:00:00+05:30')
    pg.add_init_script("localStorage.setItem('dp1',%s)"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
    ck('card shown, 0 streak','स्ट्रीक: 0' in pg.inner_text('body'))
    # make days 3..7 Oct complete: all tasks + water
    pg.evaluate("""()=>{for(const k of ['2026-10-05','2026-10-06','2026-10-07','2026-10-08']){st.done[k]={};tasks(k).forEach(x=>st.done[k][x.id]=true);st.water[k]=12}save();render()}""")
    z=pg.evaluate("streakInfo()");ck('streak 4 (today incomplete, not broken)',z['cur']==4 and z['best']==4,z)
    pg.evaluate("""()=>{const k='2026-10-06';st.done[k]={};st.water[k]=0;save();render()}""")
    z=pg.evaluate("streakInfo()");ck('break resets: cur 2, best 2',z['cur']==2 and z['best']==2,z)
    pg.evaluate("""()=>{const k='2026-10-09';st.done[k]={};tasks(k).forEach(x=>st.done[k][x.id]=true);st.water[k]=12;save();render()}""")
    z=pg.evaluate("streakInfo()");ck('today counts: cur 3',z['cur']==3,z)
    pg.evaluate("setTab('prog')");pg.evaluate("setTab('today')");ck('badge chip after 3',pg.locator('text=🏅 3 दिन').count()==1)
    pg.evaluate("sel='2026-10-01';render()");ck('pre-start no card','स्ट्रीक' not in pg.inner_text('body'))
    for t in ['cal','ex','trv','kc','timer','prog','today']:
        pg.evaluate(f"setTab('{t}')")
    ck('no errors',not errs,errs);b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
