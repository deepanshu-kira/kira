import json,sys
from playwright.sync_api import sync_playwright
URL='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','..','..','public','fitness','index.html'))+''
res=[];errs=[]
def ck(n,c,x=''):
    res.append(bool(c)); print(('PASS' if c else 'FAIL'),n,x if not c else '')
def new(b,ls=None,t='2026-10-09T10:00:00+05:30'):
    ctx=b.new_context(viewport={'width':390,'height':844})
    pg=ctx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    pg.clock.install(time=t)
    if ls: pg.add_init_script("if(!sessionStorage.__i){sessionStorage.__i=1;"+';'.join(f"localStorage.setItem({json.dumps(k)},{json.dumps(v)})" for k,v in ls.items())+"}")
    pg.goto(URL); pg.wait_for_timeout(400); return ctx,pg
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx,pg=new(b,{'dp1':json.dumps({'start':'2026-10-03','goalDate':'2026-11-20','goalName':'Anniversary','tw':70,'ht':180,'age':26,'sex':'m','done':{},'water':{},'custom':{},'log':{},'extra':{},'tr':{},'yt':{},'xs':{},'ca':{},'dl':{},'tgt':1850,'md':{},'seen':1,'u':1})})
    ck('loads, no errors',not errs,errs)
    ck('today tab has recovery card',pg.locator('[data-sl]').count()==7 and pg.locator('[data-en]').count()==5)
    # sleep / energy
    pg.click('[data-sl="6"]'); pg.click('[data-en="4"]')
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"))
    ck('sleep+energy saved',s['slp']['2026-10-09']==6 and s['en']['2026-10-09']==4,s.get('slp'))
    ck('aria-pressed',pg.locator('[data-sl="6"]').get_attribute('aria-pressed')=='true')
    pg.click('[data-sl="7.5"]')
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')"))
    ck('7.5h saved + auto sleep tick',s['slp']['2026-10-09']==7.5 and s['done']['2026-10-09'].get('sl'),s['done'])
    # resume: start plan session
    pg.evaluate("setTab('ex')"); pg.wait_for_timeout(200)
    btn=pg.locator('[data-pg],[data-sf]').first
    ck('start button exists',btn.count()==1)
    btn.click(); pg.wait_for_timeout(300)
    ck('PL started',pg.evaluate("!!PL"))
    pg.clock.run_for(5000); pg.evaluate("adv(false)") if pg.evaluate("typeof adv")=='function' else None
    i=pg.evaluate("PL.i"); n=pg.evaluate("PL.S.length"); pg.evaluate("savePL()")
    ck('PL saved to storage',pg.evaluate("!!localStorage.getItem('dp1pl')"))
    saved=pg.evaluate("localStorage.getItem('dp1pl')"); dp1=pg.evaluate("localStorage.getItem('dp1')")
    ctx.close()
    # reload w/ saved
    ctx,pg=new(b,{'dp1':dp1,'dp1pl':saved})
    ck('resume card shown',pg.locator('[data-rsm]').count()==1)
    pg.click('[data-rsm]'); pg.wait_for_timeout(300); print('ERRS',errs, pg.evaluate('[!!PL,tab]'))
    ck('resumed paused at same step',pg.evaluate("PL&&PL.i")==i and pg.evaluate("PL.run")==False and pg.evaluate("PL.S.length")==n,(i,pg.evaluate("PL&&PL.i")))
    ck('resumed has kind/title',pg.evaluate("PL.kind")=='plan' and len(pg.evaluate("PL.title"))>0)
    # finish clears
    pg.evaluate("PL.fin=true;savePL()")
    ck('cleared on finish',pg.evaluate("localStorage.getItem('dp1pl')")is None)
    ctx.close()
    # dismiss
    ctx,pg=new(b,{'dp1':dp1,'dp1pl':saved}); pg.click('[data-rsx]'); pg.wait_for_timeout(200)
    ck('dismiss removes',pg.evaluate("localStorage.getItem('dp1pl')")is None and pg.locator('[data-rsm]').count()==0); ctx.close()
    # expiry
    o=json.loads(saved); o['at']-=7*3600*1000
    ctx,pg=new(b,{'dp1':dp1,'dp1pl':json.dumps(o)}); ck('6h expiry hides card',pg.locator('[data-rsm]').count()==0); ctx.close()
    # corrupt / hostile
    for name,v in [('garbage','{{{'),('null','null'),('S str','{"S":"x"}'),('bad phase',json.dumps({**json.loads(saved),'S':[{'ph':'evil','sec':5},{'ph':'work','sec':5}]})),('huge',json.dumps({**json.loads(saved),'S':[{'ph':'work','sec':5}]*500}))]:
        e0=len(errs); ctx,pg=new(b,{'dp1':dp1,'dp1pl':v}); ck('corrupt '+name+' -> no card/no error',pg.locator('[data-rsm]').count()==0 and len(errs)==e0,errs[e0:]); ctx.close()
    # XSS
    h=json.loads(saved); h['title']='<img src=x onerror=window.__x=1>'; h['S'][0]['n']='<b id=pwn>x</b>'; h['S'][0]['fin']={'id':'a"><script>','k':1}; h['S'][0]['sec']=99999; h['kc']=99999; h['i']=0; h['left']=99999
    ctx,pg=new(b,{'dp1':dp1,'dp1pl':json.dumps(h)})
    ck('xss title not executed',pg.evaluate("window.__x")is None and pg.locator('img[src=x]').count()==0)
    pg.click('[data-rsm]'); pg.wait_for_timeout(300)
    ck('xss name escaped',pg.locator('#pwn').count()==0)
    ck('sec/kc clamped',pg.evaluate("PL.S[0].sec")<=3600 and pg.evaluate("PL.kc")<=5000 and pg.evaluate("PL.S[0].fin")is None)
    ctx.close()
    # sanitize slp/en
    bad=json.loads(dp1); bad['slp']={'2026-10-09':99,'2026-10-08':6.3,'x':5}; bad['en']={'2026-10-09':9,'2026-10-08':3.7}
    ctx,pg=new(b,{'dp1':json.dumps(bad)})
    s=json.loads(pg.evaluate("localStorage.getItem('dp1')") )
    r=pg.evaluate("sanitize(JSON.parse(JSON.stringify(%s)))"%json.dumps(bad))
    ck('sanitize slp',r['slp'].get('2026-10-09')in(None,)or r['slp']['2026-10-09']<=14,r['slp']); ck('sanitize en',all(1<=v<=5 and v==int(v) for v in r['en'].values()),r['en']); ck('sanitize drops bad key',('x' not in r['slp']),r['slp']); ctx.close()
    # coach: low sleep+energy
    low=json.loads(dp1); low['slp']={f'2026-10-0{d}':5 for d in (6,7,8,9)}; low['en']={f'2026-10-0{d}':1 for d in (6,7,8,9)}
    ctx,pg=new(b,{'dp1':json.dumps(low)})
    html=pg.content()
    ck('coach sleep advice',('नींद' in html) and ('data-lv="-1"' in html)); ctx.close()
    ck('no page errors overall',not errs,errs)
    b.close()
print(sum(res),'/',len(res)); sys.exit(0 if all(res) else 1)
