import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{'2026-10-09':{'wa':True}},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
JS="""()=>{function parse(c){const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const a=m[1].split(/[ ,\\/]+/).map(Number);return{r:a[0],g:a[1],b:a[2],a:a.length>3?a[3]:1}}
function L(c){const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b)}
function bg(e){let layers=[];while(e){const cs=getComputedStyle(e);if(cs.backgroundImage&&cs.backgroundImage!=='none'&&!e.matches('body'))return null;const c=parse(cs.backgroundColor);if(c&&c.a>0){if(c.a>=.99){let base=c;for(const l of layers.reverse()){base={r:l.r*l.a+base.r*(1-l.a),g:l.g*l.a+base.g*(1-l.a),b:l.b*l.a+base.b*(1-l.a),a:1}}return base}layers.push(c)}e=e.parentElement}return null}
const out=[];document.querySelectorAll('#v *,#nv *').forEach(e=>{if(!e.offsetParent&&e.tagName!=='BODY')return;const t=[...e.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()).map(n=>n.textContent.trim()).join('');if(!t)return;const cs=getComputedStyle(e);if(cs.opacity<1)return;const f=parse(cs.color),b=bg(e);if(!f||!b)return;const l1=L(f),l2=L(b),r=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.6&&+cs.fontWeight>=700);if(r<(big?3:4.5))out.push([t.slice(0,30),r.toFixed(2),e.className])});return out.slice(0,15)}"""
with sync_playwright() as p:
    b=p.chromium.launch();tot=0
    for sch in ['light','dark']:
        pg=b.new_page(viewport={'width':390,'height':844},color_scheme=sch);pg.clock.install(time='2026-10-09T21:30:00+05:30')
        pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
        for t in ['today','cal','ex','trv','med','kc','timer','prog']:
            pg.evaluate(f"setTab('{t}')");pg.wait_for_timeout(100)
            r=pg.evaluate(JS);tot+=len(r)
            if r:print(sch,t,r)
    print('contrast failures',tot);b.close()
