import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
done={'2026-10-%02d'%d:{'wo':True} for d in (5,7,9)}
done['2026-10-11']={'wa':True,'wo':True}
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':done,'water':{},'custom':{},'log':{},'lv':1,'mdt':[{'d':'2026-10-11','n':'m3','s':300}],'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
MOCK="window.__sp=[];window.open=()=>null;Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__sp.push(u.text),cancel(){}},configurable:true});"
ok=True
def ck(m,c,x=''):
    global ok;print(('PASS ' if c else 'FAIL ')+m,'' if c else x);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
  def new(tm,seed=S):
    pg=b.new_page(viewport={'width':390,'height':844});pg.errs=[];pg.on('pageerror',lambda e:pg.errs.append(str(e)));pg.clock.install(time=tm);pg.add_init_script(MOCK)
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(seed)));pg.goto(URL);pg.wait_for_timeout(300);return pg
  pg=new('2026-10-11T09:00:00+05:30')
  t=pg.inner_text('#v')
  ck('rings svg 3 tracks+progress',pg.evaluate("document.querySelectorAll('.rg3 circle').length")>=4,pg.evaluate("document.querySelectorAll('.rg3 circle').length"))
  ck('move 2/3 in legend','चाल 2/3' in t,t[:300])
  ck('calm 5/10 in legend','ध्यान 5/10' in t)
  ck('ring aria label','चाल 2 में से 3' in pg.evaluate("document.querySelector('.rg3').getAttribute('aria-label')"))
  ck('level chip','लेवल' in t)
  ck('workout difficulty setting untouched (lv=1)',pg.evaluate("st.lv")==1)
  ck('xl set silently, no toast',pg.evaluate("st.xl>=1")and pg.evaluate("getComputedStyle(document.getElementById('toast')).display")!='block')
  xi=pg.evaluate("xpInfo()");ck('xp math',xi['xp']>=3*40+0 and xi['L']>=1,xi)
  # level-up toast
  pg.evaluate("st.xl=1;st.done['2026-10-04']={wa:1,wo:1,wp:1,ml:1,pr:1,sl:1,sa:1};st.water['2026-10-04']=12;save();render()");pg.clock.run_for(3000)
  ck('level up toast',pg.evaluate("st.xl")>1 and 'लेवल' in pg.evaluate("document.getElementById('toast').textContent"),pg.evaluate("[st.xl,document.getElementById('toast').textContent]"))
  pg.evaluate("setTab('prog')");ck('level card on progress','⭐ लेवल' in pg.inner_text('#v') and pg.locator('.xpb').count()==1)
  ck('no h-scroll',not pg.evaluate("document.documentElement.scrollWidth>innerWidth+2"));ck('no errors',not pg.errs,pg.errs)
  # sanitize bad xl
  pg.evaluate("st.xl=500;localStorage.setItem('dp1',JSON.stringify(st))");pg.reload();pg.wait_for_timeout(300);ck('xl clamped',1<=pg.evaluate("st.xl")<=99 and pg.evaluate("st.lv")==1)
  # med tab suggestions by hour
  for tm,exp in (('2026-10-11T07:30:00+05:30','शांति ध्यान'),('2026-10-11T13:00:00+05:30','5 मिनट रीसेट'),('2026-10-11T22:30:00+05:30','रात का योग निद्रा')):
    q=new(tm,dict(S,mdt=[]));q.evaluate("setTab('med')");t=q.inner_text('#v');i=t.find('अभी आपके लिए');ck(tm[11:16]+' suggests '+exp,exp in t[i:i+120],t[i:i+120])
  q=new('2026-10-11T22:30:00+05:30',dict(S,mdt=[{'d':'2026-10-11','n':'m2','s':900}]));q.evaluate("setTab('med')");t=q.inner_text('#v');i=t.find('अभी आपके लिए');ck('after m2 done suggests sleep sounds','नींद की आवाज़ें' in t[i:i+120])
  # course dots
  q=new('2026-10-12T09:00:00+05:30',dict(S,mdt=[{'d':'2026-10-%02d'%d,'n':'m1','s':900} for d in (6,7,8)]));q.evaluate("setTab('med')")
  ck('course 3/7 dots',q.evaluate("document.querySelectorAll('.cdot.on').length")==3 and 'दिन 3/7' in q.inner_text('#v'))
  ck('course next = index 3 (m5 gratitude)','कृतज्ञता ध्यान' in q.inner_text('#v')[q.inner_text('#v').find('आज का सेशन'):][:80])
  # run SOS m4 fully
  q.click('[data-ms="m4"]');q.wait_for_timeout(100);ck('SOS player','SOS' in q.inner_text('#v') or q.evaluate("MS&&MS.id==='m4'"))
  ck('music mood breath for step2',q.evaluate("MED.m4.steps.map(x=>x.mu).join()")=='settle,breath,close')
  q.clock.run_for(185000);q.wait_for_timeout(200);ck('SOS finished + logged',q.evaluate("MS&&MS.fin")and q.evaluate("st.mdt.filter(x=>x.n==='m4').length")==1)
  q.evaluate("msStop()")
  # sleep sounds silent middle
  q.evaluate("__sp.length=0");q.evaluate("setTab('med')");q.click('[data-ms="m6"]');q.clock.run_for(65000);q.clock.run_for(5000)
  ck('sleep: only intro spoken, middle silent',1<=len(q.evaluate("__sp"))<=6 and not any('मौन' in x for x in q.evaluate("__sp")),q.evaluate("__sp"))
  q.clock.run_for(1200000);ck('sleep session completes',q.evaluate("MS&&MS.fin"))
  ck('sleep no errors',not q.errs,q.errs)
  q.evaluate("msStop()")
  # timer
  q.evaluate("setTab('med')");q.click('[data-ms="m7"]');q.clock.run_for(100000);ck('timer running with chimes mood aware',q.evaluate("MU&&MU.mood")=='aware',q.evaluate("MU&&MU.mood"))
  q.evaluate("msStop()");ck('timer no errors',not q.errs,q.errs)
  b.close()
print('ALL OK' if ok else 'FAILED')
