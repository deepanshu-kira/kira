'use strict';
// Analysis view used by the Instagram and Shorts tabs. platform = 'yt' | 'ig'
async function growthCard(platform) {
  const box = el('div', { class: 'stack' });
  const paint = (d) => {
    box.replaceChildren();
    if (d.error) return box.append(card('trending', 'Analysis', el('p', { class: 'dim' }, d.error)));
    const act = async (path, body) => { const r = await send('/growth/' + path, 'POST', body || {}); if (r.error) toast(r.error, 'bad'); else paint(r); };
    const part = d.report ? d.report[platform] : null;
    box.append(card('trending', 'Reach kyun nahi aa rahi', [
      el('p', { class: 'dim' }, d.report ? 'Aakhri jaanch: ' + when(d.report.at) : 'Abhi tak jaanch nahi hui.'),
      el('div', { class: 'row' },
        btn('Abhi jaancho', async () => { toast('Jaanch chal rahi hai...'); await act('run'); }, 'pri', 'refresh'),
        btn(d.auto ? 'Auto sudhaar: ON' : 'Auto sudhaar: OFF', () => act('auto', { on: !d.auto }), 'ghost')),
      part && part.error ? el('p', { class: 'dim' }, part.error) : null,
    ], null, 'hl'));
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
