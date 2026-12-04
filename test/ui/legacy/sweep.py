import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
bad=[];errs=[]
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':390,'height':844});pg.on('pageerror',lambda e:errs.append(str(e)));pg.clock.install(time='2026-10-09T10:00:00+05:30')
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(300)
    res=pg.evaluate("""()=>{const out=[],modes=['home','travel','hotel','trv'];const mo=Object.keys(typeof MT!=='undefined'?MT:{});
    const d0=new Date(2026,9,1);
    for(let i=0;i<70;i++){const d=new Date(d0);d.setDate(d.getDate()+i);const k=ds(d);
      for(const m of ['home',...mo]){
        if(m==='home')delete st.md[k];else st.md[k]=m;
        try{sel=k;for(const t of ['today','ex','trv','kc']){tab=t;render0();const h=document.getElementById('v').innerHTML;if(/NaN|undefined|\\[object/.test(h))out.push(k+' '+m+' '+t+' has NaN/undefined');if(h.includes('कुछ गड़बड़'))out.push(k+' '+m+' '+t+' error view')}
        const P=planEx(k);if(P){const kc=planKc(k);if(!Number.isFinite(kc)||kc<0||kc>1500)out.push(k+' kc '+kc);
          for(const it of P.items){if(!(it.kcal>=0)||!X[it.key])out.push(k+' item '+it.key)}}
        const p=pct(k);if(!(p>=0&&p<=100))out.push(k+' pct '+p);
        for(const f of [eat,burn,defi]){if(!Number.isFinite(f(k)))out.push(k+' fn NaN')}
        if(!tasks(k).every(x=>x.id&&x.t))out.push(k+' task shape')
        }catch(e){out.push(k+' '+m+' EXC '+e.message)}
      }delete st.md[k]}
    return out.slice(0,40)}""")
    print('modes tested; issues:',len(res));[print(' ',x) for x in res]
    print('page errors',errs)
    b.close()
sys.exit(1 if res or errs else 0)
