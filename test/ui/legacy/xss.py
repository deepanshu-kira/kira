import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
P='<img src=x onerror="window.__x=1">'
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':P,'tw':80,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
with sync_playwright() as p:
  b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});er=[];pg.on('pageerror',lambda e:er.append(str(e)+' || '+str(getattr(e,'stack',''))[:400]));pg.on('dialog',lambda d:d.dismiss())
  pg.clock.install(time='2026-10-11T09:00:00+05:30');pg.add_init_script("window.open=()=>null")
  pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
  # inject payload into every string leaf of live state (non-date), plus into custom/extra structures via the app's own shapes
  pg.evaluate("""(P)=>{const walk=o=>{if(Array.isArray(o)){o.forEach((v,i)=>{if(typeof v==='string'&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(v)&&!/^(m[1-7]|[A-Z]\\d?)$/.test(v))o[i]=P;else walk(v)})}else if(o&&typeof o==='object'){for(const k in o){const v=o[k];if(typeof v==='string'&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(v)&&!['sex','mode','start','goalDate'].includes(k))o[k]=P;else walk(v)}}};
  const d='2026-10-11';st.custom[d]=[{id:'c1',t:P,d:false}];st.extra[d]=[{n:P,k:100,p:5}];st.tr[d]=P;st.xs[d]={n:P};st.mdt=[{d,n:'m1',s:600}];st.hist=[{d,n:P,t:P,s:100,k:P,x:P}];st.vd=[P];st.log[d]={k:90,w:70,n:P};
  walk(st);localStorage.setItem('dp1',JSON.stringify(st))}""",P)
  pg.reload();pg.wait_for_timeout(400)
  seen=set()
  for t in ['today','cal','ex','trv','med','kc','timer','prog']:
    pg.evaluate("setTab('%s')"%t);pg.wait_for_timeout(150)
    n=pg.evaluate("document.querySelectorAll('img[src=x]').length");x=pg.evaluate("window.__x||0")
    print(t,'injected img nodes:',n,'executed:',x)
  # also the backup/report text and restore with payload
  print('reportText has raw html?', '<img' in pg.evaluate("reportText()"))
  print('errors:',er[:3])
  pg.evaluate("setTab('prog')");pg.wait_for_timeout(100)
  er.clear()
  for t in ['today','cal','ex','trv','med','kc','timer','prog']:
    pg.evaluate("setTab('%s')"%t);pg.wait_for_timeout(100);print(t,er[:1]);er.clear()
