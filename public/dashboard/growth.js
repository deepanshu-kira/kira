'use strict';
// Small shared pieces for the Analysis, Shorts and Reels views.
const gNum = (x) => (typeof x === 'number' ? x.toLocaleString('en-IN') : '-');
function gTiles(list) {
  return el('div', { class: 'grid g-tiles' }, list.map(([label, value, sub]) => el('div', { class: 'g-tile' },
    el('div', { class: 'faint' }, label), el('b', {}, value), sub ? el('div', { class: 'faint' }, sub) : null)));
}
function gTrend(title, history, key) {
  const pts = (history || []).filter((h) => typeof h[key] === 'number').slice(0, 14).reverse();
  if (pts.length < 2) return null;
  const max = Math.max(1, ...pts.map((p) => p[key]));
  return el('div', { class: 'stack' }, el('div', { class: 'faint' }, `${title}: ${gNum(pts[0][key])} → ${gNum(pts[pts.length - 1][key])}`),
    el('div', { class: 'g-bars', role: 'img', 'aria-label': title + ' trend' }, pts.map((p) => el('i', { style: `height:${Math.max(4, Math.round((p[key] / max) * 100))}%`, title: `${when(p.at)}: ${gNum(p[key])}` }))));
}
function gNumbers(platform, s, hist) {
  if (!s) return null;
  const yt = platform === 'yt';
  return card('chart', 'Numbers', [
    gTiles(yt ? [['7 din mein Short', gNum(s.week)], ['Total views', gNum(s.views), 'pichhle uploads'], ['Median views', gNum(s.median)], ['Watch %', s.watchPct === null ? '-' : s.watchPct + '%']]
      : [['Followers', gNum(s.followers)], ['Median reach', gNum(s.reach)], ['7 din mein post', gNum(s.week)], ['Share / Save', `${gNum(s.shares)} / ${gNum(s.saved)}`]]),
    gTrend(yt ? 'Total views' : 'Median reach', hist, yt ? 'ytViews' : 'igReach'),
    gTrend(yt ? 'Median views' : 'Followers', hist, yt ? 'ytMedian' : 'followers'),
    yt && s.best ? el('p', { class: 'dim' }, `Sabse achha: ${s.best.title} (${gNum(s.best.views)} views)`) : null,
  ]);
}

// Analysis view used by the Instagram and Shorts tabs. platform = 'yt' | 'ig'
async function growthCard(platform) {
  const box = el('div', { class: 'stack' });
  const paint = (d) => {
    box.replaceChildren();
    if (d.error) return box.append(card('trending', 'Analysis', el('p', { class: 'dim' }, d.error)));
    const act = async (path, body) => { const r = await send('/growth/' + path, 'POST', body || {}); if (r.error) toast(r.error, 'bad'); else paint(r); };
    const part = d.report ? d.report[platform] : null;
    box.append(card('trending', 'Reach kyun nahi aa rahi', [
      el('p', { class: 'dim' }, (d.report ? 'Aakhri jaanch: ' + when(d.report.at) : 'Abhi tak jaanch nahi hui.') + ' · Roz 9 AM aur 9 PM IST, report Telegram par bhi.'),
      el('div', { class: 'row' },
        btn('Abhi jaancho (Telegram par bhi)', async () => { toast('Jaanch chal rahi hai...'); await act('run'); }, 'pri', 'refresh'),
        btn(d.auto ? 'Auto sudhaar: ON' : 'Auto sudhaar: OFF', () => act('auto', { on: !d.auto }), 'ghost')),
      d.report ? el('p', { class: 'dim' }, ({ sent: 'Telegram: aakhri report pahunch gayi.', waiting: 'Telegram: abhi nahi gayi, 5 minute mein dobara koshish hogi.', failed: 'Telegram: report nahi ja saki. Bot ko /start bhejo aur TELEGRAM_BOT_TOKEN, OWNER_CHAT_ID check karo.', off: 'Telegram set nahi hai: TELEGRAM_BOT_TOKEN aur OWNER_CHAT_ID secrets daalo.' })[d.telegram] || '') : null,
      part && part.error ? el('p', { class: 'dim' }, part.error) : null,
    ], null, 'hl'));
    const nums = part ? gNumbers(platform, part.stats, d.history) : null;
    if (nums) box.append(nums);
    for (const f of (part ? part.findings : [])) box.append(card('', '', [
      el('div', { class: 'row' }, el('span', { class: 'badge ' + (f.level === 'bad' ? 'bad' : f.level === 'info' ? 'ok' : '') }, f.level === 'bad' ? 'Bada issue' : f.level === 'warn' ? 'Sudhaar' : 'Info'), el('b', {}, f.title)),
      el('p', { class: 'dim' }, f.why), el('p', {}, f.todo), el('div', { class: 'faint' }, f.fix ? 'KIRA ise khud badal sakti hai' : f.level === 'info' ? '' : 'Ye tumhe karna hoga'),
    ]));
    const log = (d.log || []).filter((c) => c.platform === platform);
    if (log.length) box.append(card('history', 'KIRA ne kya badla', log.slice(0, 10).map((c) => el('div', { class: 'row' },
      el('span', { class: 'grow' }, `${when(c.at)} · ${c.why} · ${c.key} = ${String(c.to).slice(0, 50)}`),
      c.undone ? el('span', { class: 'faint' }, 'wapas liya') : btn('Undo', () => act('undo', { at: c.at, key: c.key }), 'ghost')))));
  };
  paint(await getJson('/growth'));
  return box;
}
