import json
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
S={'start':'2026-10-03','goalDate':'2026-11-20','goalName':'A','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1}
r=[];errs=[]
def ck(n,c,x=''):r.append(bool(c));print('PASS' if c else 'FAIL',n,'' if c else x)
MOCK="window.__sp=[];window.__vb=[];navigator.vibrate=p=>{window.__vb.push(p);return true};Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t},configurable:true});Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__sp.push(u.text),cancel(){}},configurable:true});"
with sync_playwright() as p:
    b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    c=b.new_context(viewport={'width':390,'height':844});pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text else None)
    pg.clock.install(time='2026-10-10T10:00:00+05:30');pg.add_init_script(MOCK)
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(dict(S,amb='bogus',mdur={'m6':30,'m7':7,'m1':20},hap='yes'))))
    pg.goto(URL);pg.wait_for_timeout(300)
    ck('sanitize amb/mdur/hap',pg.evaluate("st.amb==='auto'&&st.mdur.m6===30&&st.mdur.m7===undefined&&st.mdur.m1===undefined&&st.hap===false"),pg.evaluate("JSON.stringify([st.amb,st.mdur,st.hap])"))
    pg.evaluate("tab='med';render()");pg.wait_for_timeout(100)
    ck('amb card in list',pg.locator('[data-amb]').count()==6)
    ck('9 session cards',pg.locator('[data-ms]').count()>=9)
    ck('m6 chip 30 on',pg.locator('[data-dur="m6:30"].on').count()==1)
    pg.click('[data-dur="m7:30"]');ck('m7 chip persists',pg.evaluate("st.mdur.m7===30")and pg.locator('[data-dur="m7:30"].on').count()==1)
    ck('card label 30',pg.locator('text=30 मिनट का ध्यान शुरू करें').count()>=1)
    pg.click('[data-ms="m7"]');pg.wait_for_timeout(200)
    ck('m7 total 1800',pg.evaluate("msTotal()")==1800,pg.evaluate("msTotal()"))
    ck('player layers',pg.locator('.aur').count()==1 and pg.locator('.pts i').count()==8 and pg.locator('#mdr').count()==1 and pg.locator('.hl').count()==2)
    ck('mood class',pg.evaluate("document.querySelector('.mdp').className.includes('mo-settle')"))
    ck('amb chips in player',pg.locator('.mdp [data-amb]').count()==6 and pg.locator('.mdp [data-hap]').count()==1)
    for a in ['rain','ocean','forest','stream','none','auto']:
        pg.click(f'.mdp [data-amb="{a}"]');pg.wait_for_timeout(60)
        e=pg.evaluate("MU?JSON.stringify(MU.E):'noMU'")
        ck('amb '+a+' engine',pg.evaluate("st.amb")==a and e!='noMU',e)
    pg.click('.mdp [data-amb="forest"]');pg.click('.mdp [data-amb="stream"]')
    pg.evaluate("MU.nextD=0;MU.nextK=0");pg.clock.run_for(1000);ck('stream drop scheduled',pg.evaluate("MU.nextD>Date.now()-1"))
    pg.click('.mdp [data-amb="forest"]');pg.evaluate("MU.nextK=0");pg.clock.run_for(600);ck('cricket scheduled',pg.evaluate("MU.nextK>0"))
    pg.click('.mdp [data-amb="ocean"]');pg.clock.run_for(2000);ck('ocean sway no err',not errs,errs)
    pg.click('.mdp [data-hap]');ck('haptic on',pg.evaluate("st.hap===true"))
    pg.click('[data-mx="1"]');pg.wait_for_timeout(100)
    # m8 breathing
    pg.click('[data-ms="m8"]');pg.wait_for_timeout(100);pg.evaluate("msNext()");pg.wait_for_timeout(100)
    ck('m8 breath step',pg.evaluate("MS.i===1&&msSteps()[1].cyc===12"))
    pg.clock.run_for(2000);pg.wait_for_timeout(100)
    sc=pg.evaluate("document.getElementById('orb').style.transform");ck('orb scales',sc.startswith('scale(') and sc!='scale(.8)',sc)
    ck('ow --s set',pg.evaluate("document.getElementById('ow').style.getPropertyValue('--s')")!='')
    ck('ring offset moves',pg.evaluate("+document.getElementById('mdr').style.strokeDashoffset")<289)
    ck('haptic fired',pg.evaluate("window.__vb.length")>=1,pg.evaluate("window.__vb.length"))
    pg.click('[data-mx="1"]')
    # m9 5.5 breathing, full run logs
    pg.click('[data-ms="m9"]');pg.wait_for_timeout(100);pg.evaluate("msNext()");pg.clock.run_for(6000);pg.wait_for_timeout(100)
    ck('m9 float cycle',pg.evaluate("msSteps()[1].cyc===11&&isFinite(+document.getElementById('orb').style.transform.replace(/[^0-9.]/g,''))"))
    pg.evaluate("MS.end=Date.now()+100;msSteps()[2]");pg.evaluate("msNext()");pg.wait_for_timeout(50)
    pg.clock.run_for(700000);pg.wait_for_timeout(200)
    ck('m9 finished & logged',pg.evaluate("st.mdt.some(x=>x.n==='m9')"),pg.evaluate("JSON.stringify(st.mdt)"))
    ck('no errors',not errs,errs)
    ck('no horizontal overflow',pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
    b.close()
print(sum(r),'/',len(r))
