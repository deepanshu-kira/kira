import json
from playwright.sync_api import sync_playwright
exec(open('ui.py').read().split("sch=")[0])
ok=True
def ck(m,c,x=''):
    global ok;print(('PASS ' if c else 'FAIL ')+m,'' if c else x);ok&=bool(c)
VIB="window.__v=[];navigator.vibrate=function(p){window.__v.push(p);return true};window.open=()=>null;"
with sync_playwright() as p:
  b=p.chromium.launch()
  def new(tm,reduce='no-preference'):
    c=b.new_context(viewport={'width':390,'height':844},reduced_motion=reduce);pg=c.new_page();pg.errs=[];pg.on('pageerror',lambda e:pg.errs.append(str(e)));pg.clock.install(time=tm);pg.add_init_script(VIB)
    pg.add_init_script("if(!sessionStorage.i){sessionStorage.i=1;localStorage.setItem('dp1',%s)}"%json.dumps(json.dumps(S)));pg.goto(URL);pg.wait_for_timeout(400);return pg
  pg=new('2026-10-12T18:05:00+05:30')
  # complete all but one task for today
  ids=pg.evaluate("tasks(sel).map(x=>x.id)");last=ids[-1]
  pg.evaluate("(l)=>{const D=st.done[sel]=st.done[sel]||{};tasks(sel).forEach(x=>{if(x.id!==l)D[x.id]=true});st.water[sel]=12;save();render()}",last)
  ck('seeded at <100%',pg.evaluate("pct(sel)")<100,pg.evaluate("pct(sel)"))
  pg.click('[data-k="%s"]'%last,force=True);pg.wait_for_timeout(150)
  ck('pct 100',pg.evaluate("pct(sel)")==100)
  ck('confetti on 100%',pg.locator('.cfx i').count()>=40,pg.locator('.cfx i').count())
  ck('toast shown','शाबाश' in pg.evaluate("document.getElementById('toast').textContent"))
  ck('vibrate calls (tick + celebrate)',len(pg.evaluate("__v"))>=2,pg.evaluate("__v"))
  ck('row pop class',pg.evaluate("!!document.querySelector('.t.pop')"))
  pg.clock.run_for(3500);ck('confetti auto-removed',pg.locator('.cfx').count()==0)
  # untick: no celebration
  pg.evaluate("document.getElementById('toast').textContent='';window.__v=[]");pg.click('[data-k="%s"]'%last,force=True);ck('untick: no confetti, no vibrate',pg.locator('.cfx').count()==0 and len(pg.evaluate("__v"))==0,pg.evaluate("__v"))
  # re-tick celebrates again (0..99 -> 100)
  pg.click('[data-k="%s"]'%last,force=True);ck('re-tick celebrates again',pg.locator('.cfx').count()>0)
  # already 100, ticking custom task added => no
  pg.clock.run_for(3500)
  # past date: no confetti
  pg.evaluate("sel='2026-10-10';const D=st.done[sel]=st.done[sel]||{};tasks(sel).forEach((x,i)=>{if(i)D[x.id]=true});st.water[sel]=12;save();render()")
  f=pg.evaluate("tasks(sel)[0].id");pg.click('[data-k="%s"]'%f,force=True);ck('past day complete: no confetti',pg.locator('.cfx').count()==0)
  ck('no errors',not pg.errs,pg.errs)
  # reduced motion
  q=new('2026-10-12T18:05:00+05:30','reduce');ids=q.evaluate("tasks(sel).map(x=>x.id)");last=ids[-1]
  q.evaluate("(l)=>{const D=st.done[sel]=st.done[sel]||{};tasks(sel).forEach(x=>{if(x.id!==l)D[x.id]=true});st.water[sel]=12;save();render()}",last);q.click('[data-k="%s"]'%last,force=True);q.wait_for_timeout(150)
  ck('reduced motion: no confetti but toast',q.locator('.cfx').count()==0 and 'शाबाश' in q.evaluate("document.getElementById('toast').textContent"))
  # water completes day
  w=new('2026-10-12T18:05:00+05:30');w.evaluate("(()=>{const D=st.done[sel]=st.done[sel]||{};tasks(sel).forEach(x=>{D[x.id]=true});st.water[sel]=11;save();render()})()");w.click('[data-wg="12"]');w.wait_for_timeout(100)
  ck('water 12th glass completes day -> confetti',w.locator('.cfx i').count()>0)
  ck('no errors 2',not w.errs and not q.errs,[w.errs,q.errs])
  b.close()
print('ALL OK' if ok else 'FAILED')
