import json,random,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{'2026-10-03':{'k':98,'w':74}},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
MOCK="window.__sp=[];Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__sp.push(u.text),cancel(){}},configurable:true});window.open=()=>null;"
SKIP=['data-rs2','data-rs','id="nj2"']  # destructive resets handled separately
errs=[];bad=[]
def run(seed,steps):
    random.seed(seed)
    with sync_playwright() as p:
        b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']);pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append((seed,str(e))));pg.on('dialog',lambda d:d.accept())
        pg.clock.install(time='2026-10-10T10:00:00+05:30');pg.add_init_script(MOCK)
        pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
        for i in range(steps):
            try:
                els=pg.evaluate("""()=>{const o=[];document.querySelectorAll('button,input,select,summary,[data-d]').forEach((e,idx)=>{if(!e.offsetParent&&e.tagName!=='BODY')return;if(e.closest('#nv')===null&&e.disabled)return;const a=[...e.attributes].map(x=>x.name).join(' ');if(/data-rs2|data-rs\\b|nj2|data-rs0/.test(a)||e.id==='nj2')return;o.push(idx)});return o}""")
                if not els:continue
                idx=random.choice(els)
                act=random.random()
                pg.evaluate("""([idx,act,txt])=>{try{const e=document.querySelectorAll('button,input,select,summary,[data-d]')[idx];if(!e)return;if(e.tagName==='INPUT'&&e.type==='checkbox'){e.click()}else if(e.tagName==='INPUT'&&e.type==='range'){e.value=Math.floor(Math.random()*100);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}else if(e.tagName==='INPUT'||e.tagName==='SELECT'){if(e.tagName==='SELECT'){e.selectedIndex=Math.floor(Math.random()*e.options.length)}else if(e.type==='number'){e.value=txt}else if(e.type==='date'){e.value=''}else e.value=txt;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}else e.click()}catch(x){if(!/accepts a|InvalidState/.test(String(x)))throw x}}""",[idx,act,random.choice(['','0','-5','99999','abc','12.5','<img src=x onerror=1>','75','1e9'])])
                if random.random()<.3:pg.clock.run_for(random.choice([1000,5000,40000,70000]))
                if i%10==0:
                    h=pg.evaluate("[document.documentElement.scrollWidth>innerWidth+2,/NaN|undefined|\\[object/.test(document.getElementById('v').innerText),document.getElementById('v').innerText.includes('कुछ गड़बड़')]")
                    if any(h):bad.append((seed,i,h,pg.evaluate("tab")))
            except Exception as ex:
                if 'Execution context' in str(ex) or 'Target' in str(ex):continue
                errs.append((seed,'harness '+str(ex)[:120]))
        b.close()
for s in range(1,7):run(s,220)
print('page errors:',errs[:10]);print('bad states:',bad[:10]);sys.exit(1 if errs or bad else 0)
