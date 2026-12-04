import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
MOCK="""window.__su=[];window.open=()=>null;
const V=[{name:'Generic',lang:'en-US',localService:true},{name:'Hindi local',lang:'hi-IN',localService:true},{name:'Google हिन्दी',lang:'hi-IN',localService:false}];
Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});
Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__su.push(u),cancel(){},getVoices:()=>V},configurable:true});"""
ok=True
def ck(m,c):
    global ok;print(('PASS ' if c else 'FAIL ')+m);ok&=bool(c)
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']);pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)))
  pg.clock.install(time='2026-10-10T10:00:00+05:30');pg.add_init_script(MOCK)
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
  pg.evaluate("setTab('med')")
  ck('speed slider present',pg.locator('#vrs').count()==1)
  pg.evaluate("document.getElementById('vrs').value=70;document.getElementById('vrs').dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('vrs').dispatchEvent(new Event('change',{bubbles:true}))")
  ck('slider saved st.vr=.7',pg.evaluate("st.vr")==0.7)
  pg.evaluate("say('एक वाक्य। दूसरा वाक्य। तीसरा।',1)")
  ck('first part only until end',pg.evaluate("__su.length")==1)
  ck('picked Google hi voice',pg.evaluate("__su[0].voice&&__su[0].voice.name")=='Google हिन्दी')
  ck('rate .7 pitch .9',pg.evaluate("[__su[0].rate,__su[0].pitch]")==[0.7,0.9])
  pg.evaluate("__su[0].onend()");pg.clock.run_for(800);ck('2nd part after pause',pg.evaluate("__su.length")==2 and pg.evaluate("__su[1].text")=='दूसरा वाक्य।')
  pg.evaluate("__su[1].onend()");pg.clock.run_for(800);pg.evaluate("__su[2].onend()");ck('3 parts',pg.evaluate("__su.length")==3)
  pg.evaluate("__su.length=0;say('एक। दो।');");ck('workout say not split, rate 1',pg.evaluate("[__su.length,__su[0].rate]")==[1,1])
  pg.click('[data-ms="m3"]');pg.wait_for_timeout(100)
  ck('player+music up',pg.evaluate("!!MS&&!!MU&&!!MU.cv&&MU.os.length===4&&!!MU.os[0].o2"))
  pg.clock.run_for(3000);pg.wait_for_timeout(1500)
  rms=pg.evaluate("(()=>{const d=new Float32Array(MU.an.fftSize);MU.an.getFloatTimeDomainData(d);return Math.sqrt(d.reduce((s,x)=>s+x*x,0)/d.length)})()")
  ck('music audible rms=%.4f'%rms,rms>0.0003)
  pg.evaluate("msStop()");pg.clock.run_for(3000);ck('stopped clean',pg.evaluate("!MU"))
  # restore sanitizes vr
  pg.evaluate("st.vr=9;localStorage.setItem('dp1',JSON.stringify(st))");pg.reload();pg.wait_for_timeout(300);ck('bad vr clamped',0.6<=pg.evaluate("st.vr")<=1.1)
  ck('no errors',not er);print(er[:3])
print('ALL OK' if ok else 'FAILED')
