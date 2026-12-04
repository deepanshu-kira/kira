import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1,
 'mdt':[{'d':'2026-10-08','n':'m3','s':300,'r':3},{'d':'2026-10-09','n':'m3','s':300,'r':9},{'d':'2026-10-09','n':'m1','s':900,'r':'x'}]}
MOCK="window.__sp=[];window.open=()=>null;Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__sp.push(u.text),cancel(){}},configurable:true});"
ok=True
def ck(m,c,x=None):
    global ok;print(('PASS ' if c else 'FAIL ')+m);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']);pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)))
  pg.clock.install(time='2026-10-10T10:00:00+05:30');pg.add_init_script(MOCK)
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
  ck('bad r sanitized',pg.evaluate("st.mdt.map(x=>x.r||0)")==[3,0,0])
  pg.click('#nv [data-t="med"]');pg.click('[data-ms="m3"]');pg.clock.run_for(305000);pg.wait_for_timeout(200)
  t=pg.inner_text('#v');ck('finished + rating prompt','अब कैसा लग रहा है' in t and pg.locator('[data-mr]').count()==5,t[:120])
  ck('no h-scroll',not pg.evaluate("document.documentElement.scrollWidth>innerWidth+2"))
  bs=pg.evaluate("[...document.querySelectorAll('[data-mr]')].map(b=>{const r=b.getBoundingClientRect();return [r.width,r.height]})");ck('rating buttons >=44px tall',all(h>=44 for w,h in bs) and all(w>=40 for w,h in bs),bs)
  pg.screenshot(path='rt.png')
  pg.click('[data-mr="4"]');t=pg.inner_text('#v');ck('thanks shown, buttons gone','धन्यवाद' in t and pg.locator('[data-mr]').count()==0)
  ck('saved r=4 on latest',json.loads(pg.evaluate("localStorage.getItem('dp1')"))['mdt'][-1]['r']==4)
  pg.click('[data-mx="1"]');t=pg.inner_text('#v');ck('history shows 4/5',' 4/5' in t and '3/5' in t)
  ck('avg shown (2 rated <3 -> hidden)','औसत शांति' not in t)
  pg.click('[data-ms="m3"]');pg.clock.run_for(305000);pg.click('[data-mr="5"]');pg.click('[data-mx="1"]');t=pg.inner_text('#v');ck('avg 4.0/5 over 3',('औसत शांति (पिछले 3 सेशन): 4.0/5' in t) or '4.0/5' in t,t[t.find('औसत'):][:60])
  ck('no errors',not er)
  b.close()
print('ALL OK' if ok else 'FAILED')
