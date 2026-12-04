import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
base={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
TABS=['today','cal','ex','trv','med','kc','timer','prog']
def boot(b,ls,tz='Asia/Calcutta',tm='2026-10-11T09:00:00+05:30',init=None):
    c=b.new_context(viewport={'width':390,'height':844},timezone_id=tz);pg=c.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)[:150]));pg.on('dialog',lambda d:d.dismiss())
    pg.clock.install(time=tm);pg.add_init_script("window.open=()=>null")
    if init:pg.add_init_script(init)
    if ls is not None:pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(ls))
    pg.goto(URL);pg.wait_for_timeout(300);return pg,er
def walk(pg):
    bad=[]
    for t in TABS:
        try:
            pg.evaluate("setTab('%s')"%t);txt=pg.evaluate("document.getElementById('v').innerText")
            if len(txt)<20 or 'NaN' in txt or 'undefined' in txt or '[object' in txt: bad.append((t,txt[:60]))
        except Exception as e:bad.append((t,str(e)[:80]))
    return bad
with sync_playwright() as p:
  b=p.chromium.launch()
  cases={
   'garbage text':'not json{{','null':'null','array':'[1,2,3]','number':'42','string':'"hi"','empty obj':'{}',
   'wrong types':json.dumps(dict(base,done=[],water='x',log=5,custom=None,extra=7,start=123,goalDate={},tgt='abc',tw=-5,ht=0,age=1e9,sex=3,mdt='no',hist={})),
   'huge numbers':json.dumps(dict(base,tgt=1e12,tw=1e9,ht=1e9,water={'2026-10-11':1e9},log={'2026-10-11':{'k':1e12,'w':-1}})),
   'bad dates':json.dumps(dict(base,start='2026-13-45',goalDate='abc',done={'zzz':{'wo':True}},log={'x':{'k':90,'w':70}})),
   'future start':json.dumps(dict(base,start='2030-01-01')),'old start':json.dumps(dict(base,start='2015-01-01')),
   'goal before start':json.dumps(dict(base,goalDate='2026-09-01')),
   'proto pollution':'{"__proto__":{"polluted":1},"constructor":{"prototype":{"p2":1}},"done":{"__proto__":{"x":1}}}',
  }
  for n,ls in cases.items():
    pg,er=boot(b,ls);bad=walk(pg);poll=pg.evaluate("({}).polluted===undefined&&({}).p2===undefined&&({}).x===undefined")
    print(('OK  ' if not bad and not er and poll else 'BAD ')+n,bad[:2],er[:2],'' if poll else 'POLLUTED');pg.context.close()
  # quota exceeded
  pg,er=boot(b,json.dumps(base),init="Storage.prototype.setItem=function(){throw new DOMException('full','QuotaExceededError')}")
  pg.evaluate("setTab('today')");pg.evaluate("st.water[ds(new Date())]=3;save()");bad=walk(pg);print(('OK  ' if not bad and not er else 'BAD ')+'storage quota exceeded',bad[:2],er[:2])
  pg,er=boot(b,json.dumps(base),init="Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError')}})")
  bad=walk(pg);print(('OK  ' if not bad and not er else 'BAD ')+'localStorage blocked',bad[:2],er[:2])
  # timezones
  for tz,tm in (('America/Los_Angeles','2026-10-11T03:30:00Z'),('Pacific/Kiritimati','2026-10-11T03:30:00Z'),('UTC','2026-10-11T23:50:00Z'),('Asia/Calcutta','2026-12-31T23:59:30+05:30')):
    pg,er=boot(b,json.dumps(base),tz=tz,tm=tm);bad=walk(pg);d=pg.evaluate("[ds(new Date()),sel,new Date().getHours()]");print(('OK  ' if not bad and not er else 'BAD ')+'tz '+tz,d,bad[:2],er[:2]);pg.context.close()
  # a11y: unnamed interactive controls
  pg,er=boot(b,json.dumps(dict(base,done={'2026-10-05':{'wo':True}})))
  for t in TABS:
    pg.evaluate("setTab('%s')"%t)
    r=pg.evaluate("""[...document.querySelectorAll('#v button,#v input,#v select,#v textarea,#nv button,a')].filter(e=>{if(!e.offsetParent)return false;const n=(e.getAttribute('aria-label')||e.innerText||e.textContent||'').trim()||e.title||(e.id&&document.querySelector('label[for="'+e.id+'"]'))||e.closest('label');return !n&&e.type!=='hidden'}).map(e=>e.tagName+'#'+e.id+'.'+e.className)""")
    if r:print('A11Y unnamed in',t,r[:5])
  print('html lang:',pg.evaluate("document.documentElement.lang"),'| viewport meta:',pg.evaluate("!!document.querySelector('meta[name=viewport]')"),'| title:',pg.evaluate("document.title"))
  b.close()
