import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
MOCK="window.__sp=[];Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__sp.push(u.text),cancel(){}},configurable:true});"
with sync_playwright() as p:
    b=p.chromium.launch()
    def new(ls=None):
        c=b.new_context(viewport={'width':390,'height':844});pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time='2026-10-10T10:00:00+05:30')
        pg.add_init_script(MOCK)
        if ls: pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;"+';'.join(f"localStorage.setItem({json.dumps(k)},{json.dumps(v)})" for k,v in ls.items())+"}")
        pg.goto(URL);pg.wait_for_timeout(300);return c,pg
    c,pg=new({'dp1':json.dumps(S)})
    ck('nav has 8 tabs',pg.locator('#nv button').count()==8)
    ck('no horizontal overflow',pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
    ck('nav fits viewport',pg.evaluate("(()=>{const n=document.getElementById('nv').getBoundingClientRect();return n.right<=innerWidth&&n.left>=0&&[...document.querySelectorAll('#nv button')].every(b=>b.scrollWidth<=b.clientWidth+1)})()"))
    ck('today card present','आज 15 मिनट ध्यान' in pg.inner_text('body'))
    tot=pg.evaluate("Object.fromEntries(Object.keys(MED).map(k=>[k,MED[k].steps.reduce((a,x)=>a+x.sec,0)]))")
    ck('durations',tot=={'m1':900,'m2':900,'m3':300,'m4':180,'m5':600,'m6':1200,'m7':600,'m8':300,'m9':600},tot)
    pg.click('#nv [data-t="med"]');pg.wait_for_timeout(100)
    ck('7 programs + shortcuts',pg.locator('[data-ms]').count()>=7)
    ck('sources links',pg.locator('a[href*="pmc.ncbi"]').count()==2 and pg.locator('a[target=_blank][rel*=noopener]').count()>=3)
    pg.click('[data-ms="m1"]');pg.wait_for_timeout(100)
    ck('session started + intro spoken',pg.evaluate("!!MS&&MS.i===0")and 'आराम से बैठ' in pg.evaluate("__sp[0]||''"))
    pg.clock.run_for(61000)
    ck('step 2 after 60s + spoken',pg.evaluate("MS.i")==1 and any('धीमी साँस' in x for x in pg.evaluate("__sp")),pg.evaluate("[MS.i,__sp.length]"))
    pg.clock.run_for(2000)
    sc=pg.evaluate("document.getElementById('orb').style.transform");ck('orb scales in breath step','scale(' in sc,sc)
    t1=pg.evaluate("document.getElementById('ort').textContent");ck('breath cue text',t1 in('नाक से अंदर लें','धीरे बाहर छोड़ें'),t1)
    # pause
    pg.click('[data-mp="1"]');l0=pg.evaluate("MS.left");pg.clock.run_for(20000);l1=pg.evaluate("MS.left");ck('pause freezes timer',abs(l0-l1)<0.01 and pg.evaluate("MS.run")==False,(l0,l1))
    pg.click('[data-mp="1"]');pg.clock.run_for(5000);ck('resume continues',pg.evaluate("MS.left")<l0-4,pg.evaluate("MS.left"))
    # other tab shows floating bar
    pg.evaluate("setTab('today')");ck('floating bar on other tab',pg.evaluate("getComputedStyle(document.getElementById('sb')).display")=='flex' and 'ध्यान' in pg.inner_text('#sb'))
    pg.click('#sb [data-t="med"]');pg.wait_for_timeout(100)
    ck('back to player',pg.locator('#orb').count()==1)
    # skip next
    i0=pg.evaluate("MS.i");pg.click('[data-mn="1"]');ck('skip advances',pg.evaluate("MS.i")==i0+1)
    # stop early after >60s elapsed => logs partial
    pg.click('[data-mx="1"]');pg.wait_for_timeout(100)
    ck('stop clears session',pg.evaluate("MS")is None)
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('partial logged',len(s.get('mdt',[]))==1 and s['mdt'][0]['n']=='m1' and 60<=s['mdt'][0]['s']<900,s.get('mdt'))
    # quick stop <60s not logged
    pg.click('[data-ms="m3"]');pg.clock.run_for(10000);pg.click('[data-mx="1"]');s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('short stop not logged',len(s['mdt'])==1,s['mdt'])
    # full run m3 (300s)
    pg.click('[data-ms="m3"]')
    for _ in range(31):pg.clock.run_for(10000)
    ck('finished flag',pg.evaluate("MS&&MS.fin")==True,pg.evaluate("MS"))
    ck('end line spoken',any('रीसेट पूरा' in x for x in pg.evaluate("__sp")))
    ck('done card','ध्यान पूरा हुआ' in pg.inner_text('body'))
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('full session logged 300s',len(s['mdt'])==2 and s['mdt'][1]['s']==300,s['mdt'])
    pg.click('[data-mx="1"]');ck('ok clears',pg.evaluate("MS")is None and pg.locator('[data-ms]').count()>=7)
    ck('today card shows done','आज का ध्यान हो गया' in (pg.evaluate("setTab('today');document.body.innerText")or''))
    ck('report has meditation','🧘 ध्यान: 2 सेशन' in pg.evaluate("reportText()"),pg.evaluate("reportText()"))
    # m2 full 900s
    pg.evaluate("setTab('med')");pg.click('[data-ms="m2"]')
    for _ in range(91):pg.clock.run_for(10000)
    ck('m2 finished + logged',pg.evaluate("MS&&MS.fin")==True and json.loads(pg.evaluate("localStorage.getItem('dp1')"))['mdt'][-1]['s']==900)
    pg.click('[data-mx="1"]')
    # voice off => no speech
    pg.evaluate("st.voice=false;save();window.__sp.length=0");pg.evaluate("setTab('med')");pg.click('[data-ms="m3"]');ck('voice off silent',pg.evaluate("__sp.length")==0);pg.click('[data-mx="1"]')
    pg.evaluate("st.voice=true");pg.click('[data-mtest="1"]');pg.clock.run_for(20000);ck('voice test speaks',any('आवाज़ ठीक' in x for x in pg.evaluate("__sp")))
    # sanitize
    bad={'mdt':[{'d':'2026-10-10','n':'m1','s':500},{'d':'bad','n':'m1','s':5},{'d':'2026-10-10','n':'<img>','s':100},{'d':'2026-10-10','n':'m2','s':999999},'x',None]}
    rr=pg.evaluate("sanitize(%s)['mdt']"%json.dumps(bad));ck('sanitize mdt',len(rr)==2 and rr[1]['s']==7200 and all(x['n'] in('m1','m2','m3') for x in rr),rr)
    ck('no page errors',not errs,errs)
    c.close();b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
