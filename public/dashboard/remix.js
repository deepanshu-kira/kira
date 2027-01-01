'use strict';
// Winner Machine: compares each post with Boss's own middle post. A hit gets a sequel and a copy on the other platform; a flop gets one retry with a new hook.
const RMX_AGE = 48 * 3600 * 1000; // younger posts are still collecting views, so they are not judged

function rmxRank(items, now = Date.now()) {
  const old = items.filter((x) => Number.isFinite(x.score) && Number.isFinite(x.ts) && now - x.ts > RMX_AGE);
  if (old.length < 4) return null;
  const s = old.map((x) => x.score).sort((a, b) => a - b), m = Math.floor(s.length / 2);
  const mid = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  if (mid <= 0) return null;
  const all = old.map((x) => ({ ...x, times: x.score / mid })).sort((a, b) => b.times - a.times);
  return { mid, hits: all.filter((x) => x.times >= 1.5).slice(0, 3), flops: all.filter((x) => x.times <= 0.6).slice(-3).reverse() };
}

// Best posting time from Boss's own posts: the IST 3-hour window whose middle post did best. Needs 2 posts in a window and 2 windows.
function rmxBestTime(items, now = Date.now()) {
  const by = new Map();
  for (const x of items) {
    if (!Number.isFinite(x.score) || !Number.isFinite(x.ts) || now - x.ts <= RMX_AGE) continue;
    const h = Math.floor(new Date(x.ts + 19800000).getUTCHours() / 3) * 3;
    by.set(h, [...(by.get(h) || []), x.score]);
  }
  const mid = (a) => { const s = [...a].sort((p, q) => p - q), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const slots = [...by].filter(([, a]) => a.length >= 2).map(([h, a]) => ({ h, n: a.length, mid: mid(a) })).sort((a, b) => b.mid - a.mid);
  return slots.length >= 2 ? slots[0] : null;
}

// What was already sent from this browser, so one hit is not queued twice.
const rmxSent = () => { try { return JSON.parse(localStorage.getItem('rmx_sent') || '[]'); } catch { return []; } };
const rmxMark = (id) => { try { localStorage.setItem('rmx_sent', JSON.stringify([...rmxSent(), id].slice(-200))); } catch { /* private mode */ } };

// One button that sends once: greyed out while sending and after success.
function rmxBtn(label, id, run, cls) {
  const b = btn(label, async () => {
    b.disabled = true;
    let ok = false;
    try { ok = await run(); } catch { toast('Network dikkat, dobara dabao.', 'bad'); }
    if (ok) { rmxMark(id); b.textContent = label + ' ✓'; } else b.disabled = false;
  }, cls);
  if (rmxSent().includes(id)) { b.disabled = true; b.textContent = label + ' ✓'; }
  return b;
}

const rmxBrief = (kind, title) => {
  const t = String(title).replace(/\s+/g, ' ').trim().slice(0, 100);
  return { sequel: `Part 2, is hit ka agla hissa: "${t}". Naya sawaal pehli line mein, purani baat dobara nahi.`,
    cross: `Isi topic par naya version, is platform ke andaaz mein: "${t}".`,
    retry: `Ye topic chala nahi: "${t}". Bilkul naya pehla 2 second ka hook (sawaal ya chaunkane wala drishya) aur chhota script.` }[kind];
};

function rmxCard(platform, items) {
  const yt = platform === 'yt', r = rmxRank(items);
  if (!r) return card('trending', 'Winner Machine', el('p', { class: 'dim' }, `Kam se kam 4 ${yt ? 'Short' : 'reel'} chahiye jo 2 din purani hon aur jinke ${yt ? 'views' : 'reach'} mile hon.`));
  const done = (res, ok) => { const good = !!(res && res.ok); toast(good ? ok : (res && (res.error || res.message)) || 'Nahi ho saka.', good ? '' : 'bad'); return good; };
  const toShort = async (topic) => done(await send('/shorts/ideas', 'POST', { text: topic }), 'Shorts ki idea queue mein daal diya.');
  const toReel = async (topic) => {
    if (!(await confirmDialog('Reel banayein?', topic, 'Haan, banao', false))) return false;
    return done(await send('/ig/manual-make', 'POST', { kind: 'reel', confirm: true, topic }), 'Reel ban rahi hai, Banao section mein dikhegi.');
  };
  const act = (label, kind, x, target, cls) => rmxBtn(label, `${platform}:${kind}:${x.ts}`, () => (target === 'yt' ? toShort : toReel)(rmxBrief(kind, x.title)), cls);
  const other = yt ? 'ig' : 'yt';
  const row = (x, hit) => el('div', { class: 'li' }, el('div', { class: 'body' },
    el('div', { class: 'ttl' }, x.title),
    el('div', { class: 'meta' }, `${x.times.toFixed(1)}x aapke normal se · ${x.score} ${yt ? 'views' : 'reach'}`),
    el('div', { class: 'row', style: 'margin-top:8px' }, hit
      ? [act('Part 2', 'sequel', x, platform, 'sm pri'), act(yt ? 'Isi par Reel' : 'Isi par Short', 'cross', x, other, 'sm')]
      : act('Naye hook se dobara', 'retry', x, platform, 'sm'))));
  const best = rmxBestTime(items), hh = (h) => `${String(h % 24).padStart(2, '0')}:00`;
  return card('trending', 'Winner Machine', [
    el('p', { class: 'dim' }, `Aapka normal: ${Math.round(r.mid)} ${yt ? 'views' : 'reach'}. Jo chala use dobara bhunao, jo nahi chala use ek naya mauka.`),
    best ? el('p', {}, `Aapka sabse achha samay: ${hh(best.h)} se ${hh(best.h + 3)} IST (${best.n} post par).`) : null,
    el('div', { class: 'lbl' }, 'Chal gaye'), r.hits.length ? el('div', { class: 'list' }, r.hits.map((x) => row(x, true))) : el('p', { class: 'dim' }, 'Abhi koi 1.5x wala hit nahi.'),
    el('div', { class: 'lbl' }, 'Ruk gaye'), r.flops.length ? el('div', { class: 'list' }, r.flops.map((x) => row(x, false))) : el('p', { class: 'dim' }, 'Koi bada flop nahi.'),
  ]);
}

const rmxYt = (videos) => rmxCard('yt', (videos || []).filter((v) => v.short && v.privacy === 'public' && Date.now() - Date.parse(v.publishedAt) < 90 * 86400000).map((v) => ({ title: v.title, score: Number(v.views), ts: Date.parse(v.publishedAt) })));

async function rmxIg() {
  const d = await getJson('/growth');
  const s = d && d.report && d.report.ig && d.report.ig.stats;
  if (!s) return card('trending', 'Winner Machine', el('p', { class: 'dim' }, 'Pehle Analysis section mein "Abhi jaancho" dabao.'));
  return rmxCard('ig', s.reels.map((x) => ({ title: x.caption || 'Bina caption reel', score: x.reach === null ? NaN : Number(x.reach), ts: x.ts })));
}
