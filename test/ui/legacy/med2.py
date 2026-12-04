import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
MOCK="window.__sp=[];window.__su=[];Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>{window.__sp.push(u.text);window.__su.push(u)},cancel(){}},configurable:true});"
def rms(pg):
    return pg.evaluate("""()=>{if(!MU)return -1;const d=new Float32Array(MU.an.fftSize);MU.an.getFloatTimeDomainData(d);let s=0;for(const v of d)s+=v*v;return Math.sqrt(s/d.length)}""")
with sync_playwright() as p:
    b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    def new(ls=None,clock=True):
        c=b.new_context(viewport={'width':390,'height':844});pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)))
        if clock:pg.clock.install(time='2026-10-10T10:00:00+05:30')
        pg.add_init_script(MOCK)
        if ls: pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;"+';'.join(f"localStorage.setItem({json.dumps(k)},{json.dumps(v)})" for k,v in ls.items())+"}")
        pg.goto(URL);pg.wait_for_timeout(300);return c,pg
    ls={'dp1':json.dumps(S)}
    # --- data consistency
    c,pg=new(ls)
    ck('moods mapped to every step',pg.evaluate("Object.keys(MED).every(k=>MED[k].steps.every(x=>MOODS[x.mu]))"))
    ck('music card + preview + slider on tab',(pg.evaluate("setTab('med'),document.querySelectorAll('[data-mpv]').length"))==1 and pg.locator('#muv').count()==1)
    ck('sources include singing bowl + 432',pg.locator('a[href*="westernsydney"]').count()==1 and pg.locator('a[href*="scienceinsights"]').count()==1)
    # --- mood changes with fake clock
    pg.click('[data-ms="m1"]');pg.wait_for_timeout(200)
    ck('music engine started with first mood',pg.evaluate("!!MU&&MU.mood")=='settle' or pg.evaluate("MU&&MU.mood")=='settle',pg.evaluate("MU&&MU.mood"))
    pg.clock.run_for(61000);ck('breath mood at step 2',pg.evaluate("MU.mood")=='breath',pg.evaluate("MU.mood"))
    pg.clock.run_for(5000);g=pg.evaluate("MU.c");ck('wave sync updates with breath phase',g>=0,g)
    pg.clock.run_for(240000);ck('scan mood at body scan',pg.evaluate("MU.mood")=='scan' and pg.evaluate("MS.i")==2,pg.evaluate("[MU.mood,MS.i]"))
    pg.clock.run_for(300000);ck('aware mood after scan',pg.evaluate("MU.mood")=='aware' and pg.evaluate("MS.i")==10,pg.evaluate("[MU.mood,MS.i]"))
    pg.clock.run_for(70000);ck('chime scheduler runs (nextC set)',pg.evaluate("MU.nextC>0"))
    # ducking
    pg.evaluate("__su[__su.length-1].onstart()");ck('duck on speech start',pg.evaluate("MU.duck")==1)
    [(pg.evaluate("__su[__su.length-1].onend()"),pg.clock.run_for(800)) for _ in range(8)];ck('unduck on speech end',pg.evaluate("MU.duck")==0)
    # pause
    pg.click('[data-mp="1"]');ck('pause mutes music',pg.evaluate("MU.pz")==1);pg.click('[data-mp="1"]');ck('resume unmutes',pg.evaluate("MU.pz")==0)
    # volume slider
    ck('player has volume slider',pg.locator('#muv').count()==1)
    pg.evaluate("const e=document.getElementById('muv');e.value=20;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))")
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"));ck('volume saved 0.2',abs(s['muv']-.2)<.001,s.get('muv'))
    ck('volume label updates',pg.inner_text('#muvv')=='20%' if pg.locator('#muvv').count() else True)
    # toggle off/on mid session
    pg.click('[data-mu="1"]') if pg.locator('[data-mu]').count() else None
    ck('toggle off kills music',pg.evaluate("MU")is None and json.loads(pg.evaluate("localStorage.getItem('dp1')"))['mus']==False)
    pg.click('[data-mu="1"]');ck('toggle on restarts at current mood',pg.evaluate("MU&&MU.mood")=='aware',pg.evaluate("MU&&MU.mood"))
    # stop kills
    pg.click('[data-mx="1"]');pg.clock.run_for(1800);ck('stop kills music',pg.evaluate("MU")is None)
    # music off => session without music
    pg.evaluate("st.mus=false;save()");pg.evaluate("setTab('med')");pg.click('[data-ms="m3"]');ck('no music when off',pg.evaluate("MU")is None);pg.click('[data-mx="1"]')
    pg.evaluate("st.mus=true;save()")
    # preview
    pg.evaluate("setTab('med')");pg.click('[data-mpv="1"]');ck('preview starts engine',pg.evaluate("!!MU&&MU.pv")==True);pg.clock.run_for(12000);ck('preview self-stops',pg.evaluate("MU")is None)
    # preview then start session (kill preview first)
    pg.click('[data-mpv="1"]');pg.click('[data-ms="m2"]');ck('session replaces preview',pg.evaluate("MU&&!MU.pv&&MU.mood")=='settle',pg.evaluate("MU&&[MU.pv,MU.mood]"));pg.click('[data-mx="1"]')
    # full m3 finishing fades music
    pg.evaluate("setTab('med')");pg.click('[data-ms="m3"]')
    for _ in range(30):pg.clock.run_for(10000)
    pg.clock.run_for(1000)
    ck('finish -> closing mood then fade',pg.evaluate("MS.fin")==True and pg.evaluate("MU&&MU.mood")=='close',pg.evaluate("MU&&MU.mood"))
    pg.clock.run_for(12000);ck('music stops after finish',pg.evaluate("MU")is None)
    pg.click('[data-mx="1"]')
    # sanitize
    rr=pg.evaluate("sanitize({mus:false,muv:7})");ck('sanitize clamps',rr['mus']==False and rr['muv']==1,(rr['mus'],rr['muv']))
    rr=pg.evaluate("sanitize({})");ck('sanitize defaults',rr['mus']==True and rr['muv']==.5)
    ck('no page errors',not errs,errs)
    c.close()
    # --- real audio energy (no fake clock)
    c,pg=new(ls,clock=False)
    pg.evaluate("setTab('med')");pg.click('[data-ms="m1"]');pg.wait_for_timeout(2500)
    e=rms(pg);ck('real audio produces signal',e>0.0008,e)
    st=pg.evaluate("MU.a.state");ck('audio context running',st=='running',st)
    pg.evaluate("muPause(1)");pg.wait_for_timeout(1800);e2=rms(pg);ck('paused is quieter',e2<e*0.3,(e,e2))
    pg.evaluate("muPause(0)");pg.evaluate("st.muv=0;muApply()");pg.wait_for_timeout(1800);e3=rms(pg);ck('volume 0 silent',e3<0.0004,e3)
    pg.evaluate("st.muv=1;muApply()");pg.wait_for_timeout(1500);e4=rms(pg);ck('max volume not clipping',0.002<e4<0.35,e4)
    ck('no errors real audio',not errs,errs)
    c.close();b.close()
print(sum(r),'/',len(r));sys.exit(0 if all(r) else 1)
