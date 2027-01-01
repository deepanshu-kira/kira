'use strict';
// Instagram tab (v5.17). Loaded before dash.js; runs only when the tab is opened, so it can use dash.js helpers (el, card, btn, field, toast, getJson, send ...).
// Same safety rule as dash.js: Instagram text (captions, comments, usernames) is written by other people, so it goes in with textContent / .value only, never as markup.
// Changes made here (post, reply, hide, delete, switches) are Boss's own confirmed clicks. The password is never typed here: login happens on Meta's own page, or Boss pastes a token.

const igState = { kind: 'image', open: null, seed: '', seedKind: '', sort: 'latest', make: 'photo' };
const IG_MAKE = [['photo', 'Photo banao'], ['reel', 'Reel banao'], ['link', 'Link se post']];
const IG_SECTIONS = [['aaj', 'Aaj'], ['reels', 'Reels'], ['banao', 'Banao'], ['queue', 'Queue'], ['posts', 'Posts'], ['lucky', 'Lucky draw'], ['reply', 'Auto-reply'], ['account', 'Account'], ['analysis', 'Analysis'], ['winner', 'Winner Machine']];
const IG_TAG_RE = /#[\p{L}\p{N}_]+/gu;
const IG_TAGS_DEFAULT = [
  { n: 'Brand', t: '#scaleara' },
  { n: 'Business India', t: '#smallbusinessindia #businessgrowth #startupindia #digitalmarketingindia' },
  { n: 'Website + SEO', t: '#websitedevelopment #webdesign #seoservices #landingpage' },
  { n: 'Social media', t: '#socialmediamanagement #instagramgrowth #contentcreation #reelsindia' },
  { n: 'Marketplace', t: '#sellonamazon #flipkartseller #meeshoseller #ecommerceindia' },
  { n: 'NFC', t: '#nfctag #nfcbusinesscard #tapandgo #smartshop' },
];

// ---- pure helpers (tested in test/v5_20_instagram_tab.test.ts; no DOM inside) ----
const igTagList = (s) => [...new Set((String(s || '').match(IG_TAG_RE) || []).map((x) => x.toLowerCase()))].slice(0, 30);
function igLoadTags() {
  try {
    const x = JSON.parse(store.get('ig_tagsets', '[]'));
    const mine = (Array.isArray(x) ? x : []).slice(0, 8).map((o) => ({ n: String((o && o.n) || '').slice(0, 24), t: igTagList(o && o.t).join(' '), c: 1 })).filter((o) => o.n && o.t);
    return [...IG_TAGS_DEFAULT, ...mine];
  } catch { return [...IG_TAGS_DEFAULT]; }
}
const igSaveTags = (list) => store.set('ig_tagsets', JSON.stringify(list.filter((o) => o.c).slice(0, 8).map((o) => ({ n: o.n, t: o.t }))));
// Adds only the tags that are not in the caption yet, never past 30. Returns { text, added, full }.
function igAddTags(caption, tagsText) {
  const have = new Set(igTagList(caption)), fresh = igTagList(tagsText).filter((x) => !have.has(x));
  const room = Math.max(0, 30 - have.size), add = fresh.slice(0, room);
  if (!add.length) return { text: caption, added: 0, full: fresh.length > 0 };
  const lines = String(caption).replace(/\s+$/, '').split('\n'), last = lines[lines.length - 1] || '';
  const text = last.trim().startsWith('#') ? lines.join('\n') + ' ' + add.join(' ') : (lines.join('\n') + (String(caption).trim() ? '\n\n' : '') + add.join(' '));
  return { text, added: add.length, full: fresh.length > add.length };
}
// KIRA's caption tool answers with up to 3 options and one hashtag line. Split that into pieces so each can be copied on its own.
function igParseCaption(text) {
  const rest = [], tags = [];
  for (const ln of String(text || '').split(/\r?\n/)) {
    const found = ln.match(IG_TAG_RE) || [];
    if (found.length >= 3 && ln.replace(IG_TAG_RE, '').replace(/hashtags?\W*/gi, '').trim().length < 12) tags.push(...found); else rest.push(ln);
  }
  const body = rest.join('\n').trim();
  const clean = (x) => x.replace(/^[\s*_#>-]+/, '').replace(/[\s*_]+$/, '').trim();
  const mark = /^[ \t>*_#-]*(?:(?:option|caption|version)[ \t]*#?\d+|\d+[ \t]*[.)])[ \t]*[:.)\-–]?[ \t*_]*/gim;
  let parts = body.split(mark).map(clean).filter((x) => x.length > 15);
  if (parts.length < 2) parts = body.split(/\n\s*\n/).map(clean).filter((x) => x.length > 40);
  if (!parts.length && body) parts = [body];
  return { options: parts.slice(0, 3), tags: [...new Set(tags.map((x) => x.toLowerCase()))].slice(0, 30) };
}
// Friendly checks before posting. ok: true = good, false = worth a look. Advice only, nothing is blocked.
function igCheck(kind, urls, caption) {
  const out = [], text = String(caption || '').trim(), first = text.split('\n')[0] || '', tags = igTagList(text).length;
  const links = String(urls || '').split(/\s+/).filter(Boolean);
  out.push(!text ? [false, 'Caption khali hai'] : first.length > 125 ? [false, 'Pehli line lambi hai (125 akshar tak dikhte hain)'] : [true, 'Pehli line chhoti aur saaf hai']);
  out.push(tags >= 3 && tags <= 10 ? [true, `Hashtag ${tags} (5 se 8 best)`] : [false, tags < 3 ? 'Hashtag kam hain (5 se 8 rakho)' : `Hashtag ${tags}: itne zyada nahi chahiye (5 se 8 kaafi)`]);
  out.push(/\?|whatsapp|\bdm\b|comment|link|bio|call|message|save|share/i.test(text) ? [true, 'Sawal ya CTA hai'] : [false, 'Ek sawal ya CTA jodo (comment, WhatsApp, save)']);
  if (!links.length) out.push([false, 'Media link abhi baaki hai']);
  else if (kind === 'reel') out.push(links.length === 1 && /\.(mp4|mov)(\?|#|$)/i.test(links[0]) ? [true, 'Reel ka link .mp4/.mov hai'] : [false, 'Reel ke liye ek .mp4 ya .mov link chahiye']);
  else if (kind === 'image') out.push(links.length === 1 && /\.jpe?g(\?|#|$)/i.test(links[0]) ? [true, 'Photo ka link JPEG hai'] : [false, 'Photo ke liye ek .jpg link chahiye']);
  else if (kind === 'carousel') out.push(links.length >= 2 && links.length <= 10 ? [true, `${links.length} media link`] : [false, 'Carousel mein 2 se 10 link chahiye']);
  if (text.length > 2200) out.push([false, 'Caption 2200 akshar se zyada hai']);
  return out;
}
// What the "Photo banao / Reel banao" box shows for one kind, from /ig/manual-status. Pure: no DOM.
function igMakeView(st, now = Date.now()) {
  const x = st || {}, mins = x.at ? Math.max(0, Math.floor((now - x.at) / 60000)) : 0;
  if (x.state === 'ready' && x.item) return { mode: 'ready', mins, text: 'Taiyar hai. Dekho, pasand aaye to post karo.' };
  if (x.state === 'making') return { mode: 'making', mins, text: mins < 1 ? 'Abhi shuru hui hai...' : `${mins} minute se ban rahi hai...` };
  if (x.state === 'late') return { mode: 'late', mins, text: `${mins} minute ho gaye aur kuch nahi aaya. GitHub > Actions > \"Instagram auto media\" ka log dekho.` };
  return { mode: 'idle', mins: 0, text: '' };
}
const igLocalInput = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
function igSlot(dayOffset, h, m, now = new Date()) { const d = new Date(now); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); if (d.getTime() < now.getTime() + 5 * 60000) d.setDate(d.getDate() + 1); return d; }
const igKind = (m) => ({ REELS: 'Reel', STORY: 'Story' }[m.product] || { IMAGE: 'Photo', VIDEO: 'Video', CAROUSEL_ALBUM: 'Carousel' }[m.type] || 'Post');
const igEngage = (m) => (Number(m.likes) || 0) + (Number(m.comments) || 0);
function igNudge(media, now = Date.now()) {
  const m = (media || [])[0]; if (!m) return 'Pehli post daalo. Ek chhoti reel se shuruaat achhi rehti hai.';
  const t = new Date(m.ts).getTime(); if (!Number.isFinite(t)) return '';
  const days = Math.floor((now - t) / 86400000);
  return days >= 3 ? `Aakhri post ${days} din pehle thi. Aaj ek reel ya photo daalo.` : days >= 1 ? 'Kal post hui thi. Aaj ek story ya reel se reach badhao.' : 'Aaj ki post ho chuki hai. Ab comments ke jawab de do.';
}
async function igCopy(text, label = 'Text') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = el('textarea', { class: 'ig-copybox', 'aria-hidden': 'true', tabindex: '-1' }); t.value = text; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove();
    if (!ok) throw new Error('Copy nahi hua. Text select karke copy karo.');
  }
  toast(label + ' copy ho gaya.');
}

const igPost = async (path, body) => { const r = await send(path, 'POST', body); if (r.error) { const e = new Error(r.error); e.reconnect = !!r.reconnect; throw e; } return r; };
const igBusy = (button, fn) => async () => {
  button.disabled = true;
  const old = [...button.childNodes]; button.replaceChildren('Ruko...');
  try { await fn(); } catch (e) { toast(String((e && e.message) || e), 'bad'); }
  button.replaceChildren(...old); button.disabled = false;
};
const igButton = (label, fn, cls = '', ic) => { const b = btn(label, null, cls, ic); b.addEventListener('click', igBusy(b, fn)); return b; };
const igNum = (x) => (x === undefined || x === null ? '-' : Number(x).toLocaleString('en-IN'));
const igSafeLink = (u) => (/^https:\/\/(www\.)?instagram\.com\//i.test(String(u || '')) ? String(u) : '');
const igSafeImg = (u) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(x.hostname) ? x.href : ''; } catch { return ''; } };
const igSwitch = (on, fn) => { const b = el('button', { class: 'switch' + (on ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(!!on) }); b.addEventListener('click', async () => { const n = !b.classList.contains('on'); b.disabled = true; try { await fn(n); b.classList.toggle('on', n); b.setAttribute('aria-checked', String(n)); } catch (e) { toast(String((e && e.message) || e), 'bad'); } b.disabled = false; }); return b; };
const igStat = (label, value) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, igNum(value)), el('div', { class: 'faint' }, label)));
const IG_DSTATUS = { claimed: 'Tayyar ho rahi', queued: 'Line mein', skipped: 'Chhoot gayi', failed: 'Fail', cancelled: 'Cancel' };
const IG_STATUS = { queued: 'Line mein', creating: 'Tayyar ho rahi', processing: 'Instagram tayyar kar raha', publishing: 'Post ho rahi', published: 'Post ho gayi', failed: 'Fail', cancelled: 'Cancel' };

async function instagramTab(v) {
  const st = await getJson('/ig/status');
  if (st.error) return v.append(card('camera', 'Instagram', el('p', { class: 'dim' }, st.error)));
  if (!st.connected) return v.append(igConnectCard(st));

  const d = await getJson('/ig/overview');
  if (d.reconnect || (d.connected === false)) return v.append(igConnectCard({ ...st, connected: false, bad: true }));
  if (d.error) return v.append(card('camera', 'Instagram', [el('p', { class: 'dim' }, d.error), igButton('Dobara try karo', async () => openTab('Instagram', true), '', 'refresh')]));
  const refresh = () => openTab('Instagram', true);

  // ---- account + numbers (always on top)
  const p = d.profile, ins = d.insights || {};
  const nudge = igNudge(d.media);
  // quick "banao" buttons: they show whether a photo/reel is being made or is ready, and open the right Banao page
  let mk = null; try { mk = await getJson('/ig/manual-status'); } catch { mk = null; }
  const quickBtn = (kind, label) => {
    const v = igMakeView(mk && !mk.error ? mk[kind] : null, mk && mk.now), tail = v.mode === 'making' ? ' (ban rahi hai)' : v.mode === 'ready' ? ' (taiyar, dekho)' : v.mode === 'late' ? ' (atki hai)' : '';
    return igButton(label + tail, async () => { igState.seedKind = kind; await go('banao'); }, v.mode === 'ready' ? 'pri' : '', kind === 'reel' ? 'video' : 'camera');
  };
  v.append(card('camera', p ? '@' + p.username : 'Instagram', [
    p ? el('div', { class: 'faint' }, [p.name, p.bio].filter(Boolean).join(' · ')) : el('p', { class: 'dim' }, d.profile_error || 'Profile nahi mili.'),
    p ? el('div', { class: 'row' }, [igStat('Followers', p.followers), igStat('Following', p.follows), igStat('Posts', p.posts)]) : null,
    el('div', { class: 'lbl' }, 'Pichhle 7 din'),
    el('div', { class: 'row' }, [igStat('Reach', ins.reach), igStat('Views', ins.views), igStat('Interactions', ins.total_interactions), igStat('Engaged', ins.accounts_engaged)]),
    nudge ? el('p', { class: 'dim' }, nudge) : null,
    el('div', { class: 'faint' }, 'Data ' + ago(d.at) + ' ka hai. Chhote account (100 se kam followers) ke kuch numbers Instagram deta hi nahi.'),
    el('div', { class: 'row' }, [quickBtn('photo', 'Photo banao'), quickBtn('reel', 'Reel banao'), igButton('Refresh', async () => { await getJson('/ig/overview?fresh=1'); await refresh(); }, 'ghost', 'refresh')]),
  ], null, 'hl'));

  // ---- sections: only the open one is loaded, so the tab opens fast and is short to scroll
  const body = el('div', { class: 'stack ig-body' });
  const seg = el('div', { class: 'seg ig-seg', role: 'tablist', 'aria-label': 'Instagram sections' });
  const secs = {
    aaj: () => igDailyCard(refresh),
    reels: () => igReelsCard(d.media || [], d.media_error, (k) => go(k)),
    banao: async () => igBanao(refresh),
    queue: () => igQueueCard(refresh),
    posts: async () => igPostsCard(d.media || [], d.media_error, p, (k) => go(k)),
    lucky: () => igLuckyCard(refresh),
    reply: () => igAutoCard(refresh),
    account: async () => igAccountCard(refresh),
    analysis: () => growthCard('ig'),
    winner: () => rmxIg(),
  };
  let turn = 0;
  const go = async (key) => {
    if (!secs[key]) key = 'aaj';
    store.set('ig_sec', key); const mine = ++turn;
    for (const bt of seg.children) { const on = bt.dataset.v === key; bt.classList.toggle('on', on); bt.setAttribute('aria-selected', String(on)); }
    body.replaceChildren(el('p', { class: 'dim' }, 'Ruko...'));
    try { const c = await secs[key](); if (mine === turn) body.replaceChildren(c); }
    catch (e) { if (mine === turn) body.replaceChildren(el('p', { class: 'dim' }, String((e && e.message) || e))); }
  };
  for (const [k, label] of IG_SECTIONS) seg.append(el('button', { type: 'button', role: 'tab', 'data-v': k, onclick: () => go(k) }, label));
  v.append(seg, body);
  await go(store.get('ig_sec', 'aaj'));
}

// Reels in one place: next time, make one, and how each reel did (reach/share/save come from the twice-daily analysis, so no extra Instagram calls).
async function igReelsCard(media, err, go) {
  let g = null; try { g = await getJson('/growth'); } catch { g = null; }
  const s = g && g.report && g.report.ig && g.report.ig.stats;
  const known = new Map(((s && s.reels) || []).map((r) => [String(r.id), r]));
  const reels = media.filter((m) => igKind(m) === 'Reel');
  const reach = [...known.values()].map((r) => r.reach).filter((x) => typeof x === 'number');
  const top = reach.length ? Math.max(...reach) : 0;
  return el('div', { class: 'stack' }, [
    card('video', 'Reels', [
      gTiles([['Reel ke samay (IST)', s && s.reelTimes.length ? s.reelTimes.join(', ') : '-'], ['Haal ki reels', igNum(reels.length)], ['Median reach', gNum(s ? s.reach : null), 'sab posts'], ['Best reel reach', top ? gNum(top) : '-']]),
      el('div', { class: 'row' }, [igButton('Reel banao', async () => { igState.seedKind = 'reel'; await go('banao'); }, 'pri', 'video'), igButton('Poori analysis', async () => go('analysis'), 'ghost', 'trending')]),
      s ? null : el('p', { class: 'dim' }, 'Reach ke numbers agli analytics jaanch ke baad dikhenge (Analysis > Abhi jaancho).'),
    ], null, 'hl'),
    card('camera', 'Har reel ka haal', reels.length ? el('div', { class: 'list' }, reels.map((m) => {
      const r = known.get(String(m.id)), link = igSafeLink(m.link);
      return el('div', { class: 'li' }, el('div', { class: 'body grow' }, el('b', {}, String(m.caption || 'Bina caption').split('\n')[0].slice(0, 70)),
        el('div', { class: 'faint' }, `${when(m.ts)} · like ${igNum(m.likes)} · comment ${igNum(m.comments)}` + (r ? ` · reach ${gNum(r.reach)} · share ${gNum(r.shares)} · save ${gNum(r.saved)}` : '')),
        top && r && r.reach ? el('div', { class: 'g-meter' }, el('i', { style: `width:${Math.round((r.reach / top) * 100)}%` })) : null),
        link ? el('a', { class: 'btn sm', href: link, target: '_blank', rel: 'noopener noreferrer' }, icon('external')) : null);
    })) : el('p', { class: 'dim' }, err || 'Abhi koi reel nahi mili.')),
  ]);
}

// v5.24 weekly lucky draw: Boss's own switch and buttons. Entries live on the website (scaleara.in/admin/luckydraw); KIRA only checks the Instagram comments and asks the website to pick one winner.
async function igLuckyCard(refresh) {
  const v = await getJson('/ig/lucky');
  if (v.error) return card('zap', 'Lucky draw', el('p', { class: 'dim' }, v.error));
  const day = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  const d = v.draw, lw = v.last_winner;
  const act = (label, path, ask, body = {}, cls = '', ic) => igButton(label, async () => { if (ask && !confirm(ask)) return; const r = await igPost(path, { ...body, confirm: true }); toast(r.text ? String(r.text).slice(0, 140) : 'Ho gaya.'); await refresh(); }, cls, ic);
  const link = el('input', { placeholder: 'https://www.instagram.com/reel/...', 'aria-label': 'Is hafte ki lucky draw reel ka link', maxlength: '300', spellcheck: 'false', autocapitalize: 'off' });
  const main = card('zap', 'Hafte ka free-demo lucky draw', [
    el('div', { class: 'row' }, [
      el('span', { class: 'pill ' + (v.on ? 'ok' : 'bad') }, v.on ? 'Apne-aap draw: ON' : 'Apne-aap draw: OFF'),
      !v.configured ? el('span', { class: 'pill bad' }, 'SCALEARA_KEY set nahi') : null,
      v.configured && !v.instagram ? el('span', { class: 'pill bad' }, 'Instagram jodi nahi') : null,
    ]),
    v.error ? el('p', { class: 'dim' }, 'Website se jawab nahi mila: ' + v.error) : null,
    d ? el('div', { class: 'row' }, [igStat('Entry', d.entries), igStat('Comment verify', d.verified)]) : null,
    d ? el('div', { class: 'faint' }, 'Hafta ' + d.week + ' · band hoga ' + day(d.closes_at) + ' IST · ' + (d.reel ? 'reel mil gayi' : 'reel ka link nahi mila')) : null,
    d && d.prize ? el('div', { class: 'faint' }, 'Inaam: ' + d.prize) : null,
    lw ? el('p', {}, 'Pichhla winner: ' + lw.name + ' (hafta ' + lw.week + ', ' + lw.rule + ')') : null,
    el('div', { class: 'faint' }, 'Instagram sirf comments dikhata hai, follow/like nahi: unke liye winner ki profile khud dekh lo.'),
    el('div', { class: 'row' }, [
      v.on
        ? act('Band karo', '/ig/lucky-set', 'Apne-aap draw band karein? Website par entry chalti rahegi.', { on: false }, 'ghost', 'x')
        : act('Chalu karo', '/ig/lucky-set', 'Lucky draw ON karein? Closing ke baad KIRA comments check karke ek winner chunegi aur website par dikha degi.', { on: true }, 'pri', 'zap'),
      act('Abhi draw karo', '/ig/lucky-now', 'Jo draw band ho chuka hai uska winner abhi chunein?', {}, '', 'refresh'),
      act('Redraw', '/ig/lucky-redraw', 'Pichhla winner valid nahi? Use hatakar naya winner chunein?', {}, 'ghost', 'refresh'),
    ]),
    el('div', { class: 'lbl' }, 'Is hafte ki reel ka link'),
    el('div', { class: 'row' }, [link, igButton('Link jodo', async () => { const r = await igPost('/ig/lucky-reel-link', { url: link.value, confirm: true }); toast(String(r.text || 'Ho gaya.').slice(0, 140)); await refresh(); }, '', 'plus')]),
    el('div', { class: 'row' }, [
      act('Lucky draw reel banao', '/ig/lucky-make', 'Lucky draw ki reel banana shuru karein? Post tabhi hogi jab tum dekhkar khud bhejoge.', { kind: 'reel' }, '', 'video'),
      act('Winner card banao', '/ig/lucky-make', null, { kind: 'card' }, '', 'camera'),
    ]),
  ]);
  if (!v.configured) return main;
  return el('div', { class: 'stack' }, main, await igLuckyManage(refresh));
}

// Prize, closing day/time and the entry list live on the website; this reads and changes them there. Names and phones are other people's text: textContent only.
const IG_WEEKDAYS = ['Ravivar', 'Somvar', 'Mangalvar', 'Budhvar', 'Guruvar', 'Shukravar', 'Shanivar'];
const igCsvCell = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
function igCsv(entries, week) {
  const cols = ['id', 'week', 'created_at', 'name', 'phone', 'email', 'ig_handle', 'business', 'city', 'need', 'details', 'comment_ok', 'comment_manual', 'status', 'notes'];
  return '\ufeff' + [cols.join(','), ...entries.map((e) => cols.map((c) => igCsvCell(c === 'week' ? week : c === 'created_at' ? new Date(e.created_at).toISOString() : e[c])).join(','))].join('\n');
}
async function igLuckyManage(refresh, drawId) {
  const d = await getJson('/ig/lucky-manage' + (drawId ? '?draw=' + drawId : ''));
  if (d.error) return card('settings', 'Inaam, samay aur entries', el('p', { class: 'dim' }, d.error));
  const root = el('div', { class: 'stack' }), s = d.settings, sel = d.draw;
  const reload = async (id) => root.replaceWith(await igLuckyManage(refresh, id));

  const prize = el('input', { maxlength: '160', 'aria-label': 'Inaam ka text' }); prize.value = s.prize;
  const dow = el('select', { 'aria-label': 'Draw kis din band ho' }, IG_WEEKDAYS.map((n, i) => el('option', { value: String(i) }, n))); dow.value = String(s.dow);
  const time = el('input', { type: 'time', 'aria-label': 'Band hone ka samay' }); time.value = String(s.time).padStart(5, '0');
  const settings = card('settings', 'Inaam aur band hone ka samay', [
    field('Inaam (website par dikhta hai)', prize),
    el('div', { class: 'two' }, [field('Kis din band ho', dow), field('Samay (IST)', time)]),
    el('div', { class: 'row' }, [igButton('Save karo', async () => {
      if (!confirm(`Website par badlein?\n\nInaam: ${prize.value}\nBand: ${IG_WEEKDAYS[Number(dow.value)]} ${time.value}`)) return;
      const r = await igPost('/ig/lucky-settings', { prize: prize.value, dow: Number(dow.value), time: time.value, confirm: true });
      toast(r.text); await refresh();
    }, 'pri', 'check')]),
  ]);

  const pick = el('select', { 'aria-label': 'Kis hafte ki entries' }, d.draws.map((x) => el('option', { value: String(x.id) }, `${x.week} · ${x.status} · ${x.total} entry`)));
  pick.value = String(sel.id); pick.addEventListener('change', () => reload(Number(pick.value)).catch((e) => toast(String(e.message || e), 'bad')));
  const find = el('input', { placeholder: 'Naam, phone, business se dhoondo', 'aria-label': 'Entry dhoondo', maxlength: '60' });
  const list = el('div', { class: 'list' });
  const paint = () => {
    const q = find.value.trim().toLowerCase();
    const rows = d.entries.filter((e) => !q || [e.name, e.phone, e.business, e.ig_handle, e.city].join(' ').toLowerCase().includes(q)).slice(0, 100);
    list.replaceChildren(...rows.map((e) => {
      const digits = String(e.phone || '').replace(/\D/g, ''), handle = /^[a-z0-9._]{1,30}$/.test(e.ig_handle) ? e.ig_handle : '';
      const blocked = e.status === 'blocked' || e.status === 'disqualified';
      return el('div', { class: 'li' }, el('div', { class: 'body' },
        el('div', {}, el('b', {}, e.name), ' ', el('span', { class: 'pill ' + (e.status === 'winner' ? 'ok' : blocked ? 'bad' : '') }, e.status), ' ', el('span', { class: 'pill' }, e.comment_ok || e.comment_manual ? 'comment ✓' : 'verify nahi')),
        el('div', { class: 'faint' }, [e.phone, '@' + e.ig_handle, e.business, e.city].filter(Boolean).join(' · ')),
        el('div', { class: 'faint' }, [e.need, e.details, e.notes].filter(Boolean).join(' · ')),
        el('div', { class: 'row' }, [
          digits.length >= 10 ? el('a', { href: 'https://wa.me/' + (digits.length === 10 ? '91' + digits : digits), target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp') : null,
          handle ? el('a', { href: 'https://instagram.com/' + handle, target: '_blank', rel: 'noopener noreferrer' }, 'Profile') : null,
          e.status === 'winner' ? null : igButton(blocked ? 'Wapas lo' : 'Block', async () => {
            if (!confirm(blocked ? `${e.name} ki entry draw mein wapas lein?` : `${e.name} ki entry block karein? Draw mein nahi ginegi.`)) return;
            const r = await igPost('/ig/lucky-entry', { id: e.id, act: blocked ? 'unblock' : 'block', confirm: true }); toast(r.text); await reload(sel.id);
          }, 'ghost sm', blocked ? 'refresh' : 'x'),
        ])));
    }));
    if (!rows.length) list.append(el('p', { class: 'dim' }, 'Koi entry nahi.'));
  };
  find.addEventListener('input', paint); paint();
  const entries = card('users', `Entries (${d.entries.length})`, [
    field('Hafta', pick), field('Search', find), list,
    el('div', { class: 'row' }, [igButton('CSV download', async () => {
      const url = URL.createObjectURL(new Blob([igCsv(d.entries, sel.week)], { type: 'text/csv;charset=utf-8' }));
      const a = el('a', { href: url, download: `lucky-draw-${sel.week}.csv` }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }, 'ghost', 'copy')]),
  ]);
  root.append(settings, entries);
  return root;
}

function igAccountCard(refresh) {
  return card('settings', 'Account', [
    el('p', { class: 'dim' }, 'KIRA ke paas sirf ek login token hai (encrypted). Instagram ka password KIRA ke paas kabhi nahi hota. Pura access hatana ho to Instagram app > Settings > Website permissions mein se bhi hata sakte ho.'),
    el('div', { class: 'row' }, [
      igButton('Dobara login (naya token)', async () => { await igStartLogin(); }, '', 'external'),
      igButton('Instagram hatao', async () => { if (!confirm('KIRA se Instagram hata dein? Schedule ki hui posts aur auto-reply ruk jayenge.')) return; await igPost('/ig/disconnect', {}); toast('Instagram hata diya.'); await refresh(); }, 'ghost', 'trash'),
    ]),
  ]);
}

async function igStartLogin() {
  const r = await igPost('/ig/connect-start', {});
  const w = window.open(r.url, '_blank', 'noopener');
  if (!w) location.assign(r.url);
  toast('Instagram login khul gaya. Allow karke yahan wapas aao, phir Refresh dabao.');
}

function igConnectCard(st) {
  const tok = el('input', { type: 'password', placeholder: 'Access token yahan paste karo', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Instagram access token', maxlength: '700' });
  const acct = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'Sirf Unified login token ke liye (jaise 17841456032677731)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Instagram account ID', maxlength: '30' });
  return card('camera', 'Instagram jodo', [
    st.bad ? el('p', { class: 'dim' }, 'Instagram ka pichhla login expire ho gaya ya cancel ho gaya. Dobara jodo, KIRA ke automatic kaam tab tak ruke hain.') : null,
    el('p', { class: 'dim' }, 'KIRA tumhare Instagram page ko Meta ke official API se sambhalegi: post/Reel schedule, comments ke jawab, numbers aur weekly report. Instagram ka password KIRA ko kabhi nahi milta: login Meta ke apne page par hota hai.'),
    el('div', { class: 'steps' }, [
      el('div', { class: 'st' }, el('i', {}, '1'), el('span', {}, 'Page Business ya Creator account hona chahiye (Instagram app > Settings > Account type).')),
      el('div', { class: 'st' }, el('i', {}, '2'), el('span', {}, 'Ek baar Meta app banani hai (free, 10 minute, Facebook Page ki zaroorat nahi). Poore steps: docs/INSTAGRAM.md.')),
      el('div', { class: 'st' }, el('i', {}, '3'), el('span', {}, 'Neeche "Instagram se login" dabao, ya Meta App Dashboard se token paste karo.')),
    ]),
    st.oauth ? igButton('Instagram se login', igStartLogin, 'pri', 'external') : el('p', { class: 'dim' }, 'Login button ke liye Worker secrets baaki hain (META_APP_ID, META_APP_SECRET). Tab tak token paste karke jodo.'),
    st.paste ? field('Ya token paste karo', tok) : el('p', { class: 'dim' }, 'TOKEN_ENC_KEY secret set nahi hai, isliye token safe nahi rakh sakti.'),
    st.paste ? field('Instagram account ID (EAA... token ho to zaroori)', acct) : null,
    st.paste ? igButton('Token se jodo', async () => { const r = await igPost('/ig/token', { token: tok.value, account_id: acct.value }); tok.value = ''; toast('Instagram jud gaya' + (r.username ? ': @' + r.username : '') + '.'); openTab('Instagram', true); }, '', 'check') : null,
    el('div', { class: 'row' }, [igButton('Check karo', async () => openTab('Instagram', true), 'ghost', 'refresh')]),
  ], null, 'hl');
}

// ---------------------------------------------------------------- thumbnails
// A small picture for a waiting reel / photo. Loaded only when it scrolls into view. Reels show the cover frame (new ones: the first frame, older ones: 1.5 s in).
function igSeen(box, load) {
  if (!('IntersectionObserver' in window)) return load();
  const o = new IntersectionObserver((list) => { if (list.some((x) => x.isIntersecting)) { o.disconnect(); load(); } }, { rootMargin: '200px' });
  o.observe(box);
}
function igMediaThumb(path, isVideo) {
  const m = isVideo ? el('video', { src: path + '#t=1.5', preload: 'metadata', playsinline: '', class: 'ig-cover', tabindex: '-1', 'aria-hidden': 'true' }) : el('img', { src: path, alt: '', class: 'ig-cover', loading: 'lazy' });
  if (isVideo) m.muted = true;
  m.addEventListener('error', () => m.replaceWith(icon(isVideo ? 'video' : 'camera')), { once: true });
  return m;
}
function igThumb(item) {
  const isVideo = item.kind === 'video', box = el('div', { class: 'ig-coverbox' }, icon(isVideo ? 'video' : 'camera'));
  if (item.src === 'url') return box;
  igSeen(box, async () => {
    try { const r = await getJson('/ig/pool-preview?id=' + encodeURIComponent(item.id)); if (/^\/igm\/\d+\.(jpg|mp4|mov)\?/.test(String(r.path || ''))) box.replaceChildren(igMediaThumb(r.path, r.kind === 'video')); } catch { /* the icon stays */ }
  });
  return box;
}
// The queue's media links are KIRA's own signed /igm/ links (valid 3 days). Anything else gets the icon.
function igQueueThumb(post) {
  const isVideo = post.kind === 'reel', box = el('div', { class: 'ig-coverbox' }, icon(isVideo ? 'video' : 'camera'));
  let path = '';
  try { const u = new URL(String((post.urls || [])[0] || '')); if (u.origin === location.origin && /^\/igm\/\d+\.(jpg|mp4|mov)$/.test(u.pathname)) path = u.pathname + u.search; } catch { path = ''; }
  if (path) igSeen(box, () => box.replaceChildren(igMediaThumb(path, /\.(mp4|mov)\?/.test(path))));
  return box;
}

// ---------------------------------------------------------------- cover for a reel that is ALREADY posted
// Instagram's API cannot change a posted reel. So KIRA draws the cover here (1080x1920) and Boss sets it in the Instagram app (Edit > Cover > Add from camera roll).
const igCoverTitle = (caption) => String(caption || '').split('\n')[0].replace(IG_TAG_RE, '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, '').replace(/\s+/g, ' ').replace(/([?!.\u0964]).*$/, (m, x) => (x === '.' ? '' : x)).trim().split(' ').slice(0, 7).join(' ').slice(0, 48);
function igWrap(g, words, width) {
  const lines = [];
  for (const w of words) { const last = lines.length - 1, t = last >= 0 ? lines[last] + ' ' + w : w; if (last >= 0 && g.measureText(t).width <= width) lines[last] = t; else lines.push(w); }
  return lines;
}
async function igDrawCover(title) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  const g = c.getContext('2d'), font = (px) => `700 ${px}px "Kira Display", "Kira Sans", sans-serif`;
  try { await document.fonts.load(font(100), title); } catch { /* the fallback font is used */ }
  g.fillStyle = '#0d0b0a'; g.fillRect(0, 0, 1080, 1920);
  const glow = g.createRadialGradient(540, 1420, 0, 540, 1420, 900); glow.addColorStop(0, 'rgba(255,90,44,.55)'); glow.addColorStop(1, 'rgba(255,90,44,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 1080, 1920);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = font(72); g.fillStyle = '#f1ebe3'; g.fillText('ScaleAra', 540, 430);
  g.fillStyle = '#ffd93d'; g.fillRect(300, 520, 480, 100); g.fillStyle = '#140f0c'; g.font = font(52); g.fillText('Ruko! Ye dekho', 540, 572);
  const words = String(title).toUpperCase().split(/\s+/).filter(Boolean);
  let px = 176, lines = [];
  for (; px > 70; px -= 6) { g.font = font(px); lines = igWrap(g, words, 940); if (lines.length * px * 1.2 <= 680 && lines.every((l) => g.measureText(l).width <= 940)) break; }
  const top = 1030 - (lines.length * px * 1.2) / 2 + px * 0.6;
  lines.forEach((l, i) => {
    const y = top + i * px * 1.2, lit = lines.length > 1 && i === lines.length - 1;
    if (lit) { const w = g.measureText(l).width + 48; g.fillStyle = '#ff5a2c'; g.fillRect(540 - w / 2, y - px * 0.6, w, px * 1.16); }
    g.fillStyle = lit ? '#160905' : '#f1ebe3'; g.fillText(l, 540, y);
  });
  g.font = font(54); g.fillStyle = '#f1ebe3'; g.fillText('Poora video dekho', 540, 1490);
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('Cover nahi ban paya.'))), 'image/jpeg', 0.92));
}
const igCoverDone = () => { try { const x = JSON.parse(store.get('ig_covers_done', '[]')); return new Set(Array.isArray(x) ? x.map(String) : []); } catch { return new Set(); } };
function igMarkCover(id, on) { const s = igCoverDone(); if (on) s.add(String(id)); else s.delete(String(id)); store.set('ig_covers_done', JSON.stringify([...s].slice(-300))); }
let igCoverUrl = '';
function igCoverBox(media, changed) {
  const box = el('div', { class: 'stack', hidden: true });
  const title = el('input', { maxlength: '48', 'aria-label': 'Cover par kya likha ho' }); title.value = igCoverTitle(media.caption) || 'Ye galti mat karna';
  const out = el('div', { class: 'stack' });
  const link = igSafeLink(media.link);
  box.append(
    field('Cover par likha (chhota aur dhyan kheenchne wala)', title),
    el('div', { class: 'row' }, [igButton('Cover banao', async () => {
      const blob = await igDrawCover(title.value.trim() || 'Ye galti mat karna');
      if (igCoverUrl) URL.revokeObjectURL(igCoverUrl);
      igCoverUrl = URL.createObjectURL(blob);
      out.replaceChildren(el('img', { src: igCoverUrl, alt: 'Naya cover', class: 'ig-preview' }),
        el('div', { class: 'row' }, [el('a', { class: 'btn pri', href: igCoverUrl, download: `reel-cover-${media.id}.jpg` }, 'Download'), link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Reel kholo') : null,
          igButton('Cover lag gaya', async () => { igMarkCover(media.id, true); toast('Theek hai, gin liya.'); changed(); box.hidden = true; }, 'ghost', 'check')]),
        el('p', { class: 'faint' }, 'Download na ho to photo ko der tak dabakar save karo. Phir Instagram app mein: reel kholo > ⋯ > Edit > Cover > Add from camera roll > Done.'));
    }, 'pri', 'camera')]), out);
  return box;
}

// ---------------------------------------------------------------- daily autopilot (v5.18, controls v5.21)
// Boss's own switch. While it is ON, KIRA posts every day without asking (photos + a reel from the pool). Text from the pool (notes) goes in with textContent only.
const IG_DAYS = ['Ravi', 'Som', 'Mangal', 'Budh', 'Guru', 'Shukra', 'Shani'];
async function igDailyCard(refresh) {
  const [d, hist] = await Promise.all([getJson('/ig/daily'), getJson('/ig/daily-history?days=7')]);
  if (d.error) return card('zap', 'Roz ka auto-post', el('p', { class: 'dim' }, d.error));
  const photos = el('select', { 'aria-label': 'Roz kitni photo' }, [0, 1, 2, 3, 4].map((n) => el('option', { value: String(n) }, n + ' photo')));
  const reels = el('select', { 'aria-label': 'Roz kitni reel' }, [0, 1, 2, 3, 4, 5].map((n) => el('option', { value: String(n) }, n + ' reel')));
  photos.value = String(d.photos); reels.value = String(d.reels);
  const pt = el('input', { value: (d.photoTimes || []).join(', '), 'aria-label': 'Photo ke samay', placeholder: '12:30, 21:00', maxlength: '60' });
  const rt = el('input', { value: (d.reelTimes || []).join(', '), 'aria-label': 'Reel ke samay', placeholder: '19:30', maxlength: '60' });
  const site = el('input', { value: d.site || '', 'aria-label': 'Website ka link', placeholder: 'https://www.scaleara.in', maxlength: '300' });
  const brand = el('textarea', { rows: '3', 'aria-label': 'Brand ke baare mein', placeholder: 'Khali chhodo to Scaleara ka default use hoga. Ya apne shabd likho: kya karte ho, kiske liye, tone.', maxlength: '1500' });
  const footer = el('input', { value: d.footer || '', 'aria-label': 'Har caption ke neeche line', placeholder: 'Jaise: Free demo ke liye WhatsApp karo (link bio mein)', maxlength: '220' });
  const url = el('input', { placeholder: 'https://.../photo.jpg ya reel.mp4', 'aria-label': 'Media link', maxlength: '1000', spellcheck: 'false', autocapitalize: 'off' });
  const note = el('input', { placeholder: 'Is post ka topic (optional)', 'aria-label': 'Note', maxlength: '300' });
  const out = el('div', { class: 'pre', hidden: true });
  const stock = d.stock || { image: 0, video: 0 };

  // posting days: tap a day to switch it on or off (at least one stays on)
  const picked = new Set(d.days && d.days.length ? d.days : [0, 1, 2, 3, 4, 5, 6]);
  const dayBox = el('div', { class: 'chips ig-tags', role: 'group', 'aria-label': 'Posting ke din' }, IG_DAYS.map((n, i) => {
    const b = el('button', { class: 'chip' + (picked.has(i) ? ' on' : ''), type: 'button', 'aria-pressed': String(picked.has(i)) }, n);
    b.addEventListener('click', () => {
      if (picked.has(i)) { if (picked.size === 1) return toast('Kam se kam ek din chahiye.', 'bad'); picked.delete(i); } else picked.add(i);
      b.classList.toggle('on', picked.has(i)); b.setAttribute('aria-pressed', String(picked.has(i)));
    });
    return b;
  }));

  // pause: "kuch din ruko" without losing any setting
  const pauseSel = el('select', { 'aria-label': 'Kitne din ruko' }, [['24', '24 ghante'], ['72', '3 din'], ['168', '7 din'], ['336', '14 din']].map(([v, t]) => el('option', { value: v }, t)));
  const paused = d.paused_until > Date.now();
  const pauseRow = el('div', { class: 'stack' }, [
    el('div', { class: 'row' }, [el('span', { class: 'pill ' + (paused ? 'bad' : 'ok') }, paused ? 'Roka hua: ' + when(d.paused_until) + ' tak' : 'Roka nahi hai'),
      d.today_ok === false && d.on ? el('span', { class: 'pill' }, 'Aaj posting ka din nahi hai') : null]),
    el('div', { class: 'row' }, paused
      ? [igButton('Phir chalao', async () => { await igPost('/ig/daily-set', { pause_hours: 0, confirm: true }); toast('Phir chalu.'); await refresh(); }, 'pri', 'zap')]
      : [pauseSel, igButton('Roko', async () => { if (!confirm('Autopilot ' + pauseSel.selectedOptions[0].textContent + ' ke liye roken?\n\nNayi posts nahi banengi. Jo pehle se Queue mein hain wo apne samay par jayengi (unhe Queue mein Cancel kar sakte ho).')) return; await igPost('/ig/daily-set', { pause_hours: Number(pauseSel.value), confirm: true }); toast('Roka gaya.'); await refresh(); }, 'ghost', 'x')]),
  ]);

  const skipBtn = (slot) => igButton('Skip', async () => { if (!confirm('Ye post aaj ke liye chhod dein?')) return; await igPost('/ig/daily-slot', { action: 'skip', slot, confirm: true }); toast('Skip kar diya.'); await refresh(); }, 'ghost sm', 'x');
  const unskipBtn = (slot) => igButton('Skip wapas', async () => { await igPost('/ig/daily-slot', { action: 'unskip', slot, confirm: true }); toast('Wapas line mein.'); await refresh(); }, 'ghost sm', 'refresh');

  // what happened in the last days: posted (with link), skipped, failed and why
  const rows = (hist && hist.items) || [];
  const cnt = (f) => rows.filter(f).length;
  const histBox = el('div', { class: 'stack' }, [
    el('div', { class: 'lbl' }, 'Pichhle 7 din'),
    el('div', { class: 'ig-sum2' }, [
      el('span', { class: 'pill ok' }, cnt((r) => r.post_status === 'published') + ' post hui'),
      el('span', { class: 'pill' }, cnt((r) => r.status === 'queued' && r.post_status !== 'published' && r.post_status !== 'failed') + ' line mein'),
      el('span', { class: 'pill' }, cnt((r) => r.status === 'skipped' || r.status === 'cancelled') + ' chhoot/cancel'),
      el('span', { class: 'pill ' + (cnt((r) => r.status === 'failed' || r.post_status === 'failed') ? 'bad' : '') }, cnt((r) => r.status === 'failed' || r.post_status === 'failed') + ' fail')]),
    rows.length ? el('div', { class: 'list' }, rows.slice(0, 30).map((r) => {
      const link = igSafeLink(r.permalink);
      const label = r.post_status === 'published' ? 'Post ho gayi' : r.post_status === 'failed' ? 'Fail' : IG_DSTATUS[r.status] || r.status;
      return el('div', { class: 'li' }, el('div', { class: 'body' },
        el('div', {}, el('span', { class: 'pill ' + (r.post_status === 'published' ? 'ok' : r.post_status === 'failed' || r.status === 'failed' ? 'bad' : '') }, label), ' ', r.kind === 'reel' ? 'Reel' : 'Photo', ' · ', when(r.run_at)),
        r.caption ? el('div', { class: 'faint' }, r.caption.split('\n')[0].slice(0, 110)) : null,
        r.note ? el('div', { class: 'faint' }, r.note) : null,
        link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Instagram par dekho') : null));
    })) : el('p', { class: 'dim' }, 'Abhi koi record nahi.'),
  ]);

  const main = card('zap', `Roz ka auto-post (${d.photos} photo + ${d.reels} reel)`, [
    el('p', { class: 'dim' }, 'Switch ON hone par KIRA roz khud post karti hai, bina poochhe, aur photo/reels bhi khud banati hai (scaleara.in, brand aur YouTube Shorts reference se, Hindi voice + music ke saath). Tumhe kuch bhejna nahi. Apni photo/video Telegram par bhejoge to wo pehle jayegi. Rokna ho to neeche "Roko", ya Queue mein Cancel.'),
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'Roz ka autopilot'), el('div', { class: 'faint' }, d.on ? 'ON: roz apne-aap post hogi' : 'OFF: kuch apne-aap post nahi hota')),
      igSwitch(d.on, async (on) => { if (on && !confirm('Autopilot ON karein?\n\nKIRA ' + [...picked].length + ' din/hafte roz ' + photos.value + ' photo + ' + reels.value + ' reel apne-aap Instagram par post karegi, bina poochhe. Ye sabko dikhegi.')) throw new Error('Chalu nahi kiya.'); await igPost('/ig/daily-set', { on, confirm: true }); toast(on ? 'Autopilot ON.' : 'Autopilot band.'); await refresh(); })),
    pauseRow,
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'KIRA khud photo/reel banaye'), el('div', { class: 'faint' }, d.autogen ? 'ON: GitHub pipeline roz kam stock bhar deti hai (sirf jab autopilot ON ho)' : 'OFF: sirf tumhari bheji media use hogi')),
      igSwitch(d.autogen, async (on) => { await igPost('/ig/daily-set', { autogen: on, confirm: true }); toast(on ? 'KIRA ab khud photo/reel banayegi.' : 'Khud banana band.'); })),
    el('div', { class: 'row' }, [igStat('Photo pool mein', stock.image), igStat('Reel pool mein', stock.video)]),
    stock.image < d.photos || stock.video < d.reels ? el('p', { class: 'dim' }, d.autogen ? 'Pool abhi kam hai. GitHub "Instagram auto media" agle run mein bhar dega (ya Actions mein Run workflow dabao).' : 'Pool kam hai: Telegram par aur photo/reel bhejo, ya "KIRA khud banaye" ON karo, nahi to roz ki post chhoot jayegi.') : null,
    el('div', { class: 'lbl' }, 'Aaj ka plan'),
    el('div', { class: 'list' }, [
      ...(d.today || []).map((x) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', {}, el('span', { class: 'pill ' + (x.status === 'queued' ? 'ok' : x.status === 'failed' ? 'bad' : '') }, IG_DSTATUS[x.status] || x.status), ' ', x.kind === 'reel' ? 'Reel' : 'Photo', ' · ', when(x.run_at)), x.note ? el('div', { class: 'faint' }, x.note) : null),
        x.status === 'skipped' && x.note === 'Boss ne skip kiya' ? unskipBtn(x.slot) : null)),
      ...(d.upcoming || []).map((x) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', {}, el('span', { class: 'pill' }, 'Baaki'), ' ', x.kind === 'reel' ? 'Reel' : 'Photo', ' · ', when(x.run_at))), skipBtn(x.slot))),
    ]),
    (d.today || []).length || (d.upcoming || []).length ? null : el('p', { class: 'dim' }, d.on ? (d.today_ok === false ? 'Aaj posting ka din nahi hai.' : 'Aaj ke liye kuch baaki nahi. Kal se phir.') : 'Autopilot band hai.'),
    (d.upcoming || []).length ? el('div', { class: 'row' }, [igButton('Aaj ki baaki posts chhodo', async () => { if (!confirm('Aaj ki baaki saari posts chhod dein? Kal se phir chalegi.')) return; const r = await igPost('/ig/daily-slot', { action: 'skip_today', confirm: true }); toast(r.skipped + ' post chhod di.'); await refresh(); }, 'ghost', 'x')]) : null,
    el('div', { class: 'lbl' }, 'Pool (agli posts, upar wali pehle jayegi)'),
    (d.pool || []).length ? el('div', { class: 'list' }, d.pool.map((p) => { const prev = el('div', { class: 'ig-previewbox', hidden: true }); return el('div', { class: 'li' }, igThumb(p), el('div', { class: 'body' },
      el('div', {}, p.pinned ? el('span', { class: 'pill ok' }, 'Pehle ye') : null, p.pinned ? ' ' : '', '#' + p.id + ' ', p.kind === 'video' ? 'Reel' : 'Photo', p.src === 'url' ? ' (link)' : ' (Telegram)'), p.note ? el('div', { class: 'faint' }, p.note) : null, igDupPill(p), prev),
      p.src === 'tg' ? igButton('Dekho', async () => { if (!prev.hidden) { prev.hidden = true; prev.replaceChildren(); return; } await igShowPreview(prev, p.id); }, 'ghost sm', 'eye') : null,
      p.status === undefined || p.status === 'new' ? igPostNowBtn(p, refresh) : null,
      igButton(p.pinned ? 'Pin hatao' : 'Pehle ye', async () => { await igPost('/ig/pool-pin', { id: p.id, on: !p.pinned }); toast(p.pinned ? 'Pin hata diya.' : 'Ye sabse pehle jayegi.'); await refresh(); }, 'ghost sm', 'zap'),
      igButton('Topic', async () => { const t = prompt('Is post ka topic (caption isi ke hisaab se likhi jayegi). Khali = hata do.', p.note || ''); if (t === null) return; await igPost('/ig/pool-note', { id: p.id, note: t }); toast('Topic save ho gaya.'); await refresh(); }, 'ghost sm', 'note'),
      igButton('Hatao', async () => { if (!confirm('Ye pool se hata dein?')) return; await igPost('/ig/pool-del', { id: p.id }); await refresh(); }, 'ghost sm', 'trash')); })) : el('p', { class: 'dim' }, 'Pool khali hai.'),
    el('div', { class: 'two' }, [field('Link se jodo (.jpg / .mp4)', url), field('Topic / note', note)]),
    el('div', { class: 'row' }, [igButton('Pool mein jodo', async () => { await igPost('/ig/pool-add', { url: url.value, note: note.value }); url.value = ''; note.value = ''; toast('Pool mein jud gaya.'); await refresh(); }, 'ghost', 'plus')]),
    el('div', { class: 'lbl' }, 'Settings'),
    el('div', { class: 'two' }, [field('Roz kitni photo', photos), field('Roz kitni reel', reels)]),
    el('div', { class: 'two' }, [field('Photo ke samay (IST, comma se)', pt), field('Reel ke samay (IST)', rt)]),
    el('div', { class: 'lbl' }, 'Kin dino post ho (tap karke on/off)'), dayBox,
    field('Har caption ke neeche ye line (hashtag se pehle)', footer),
    field('Website link (KIRA roz ek baar padhegi)', site), field('Brand ke baare mein (caption isi se likhi jati hai)', brand),
    el('div', { class: 'row' }, [igButton('Settings save karo', async () => { await igPost('/ig/daily-set', { photos: photos.value, reels: reels.value, photo_times: pt.value, reel_times: rt.value, days: [...picked], footer: footer.value, site: site.value, ...(brand.value.trim() ? { brand: brand.value } : {}), confirm: true }); toast('Save ho gaya.'); await refresh(); }, 'pri', 'check')]),
    el('div', { class: 'row' }, [
      igButton('Abhi ek photo post karo', async () => { if (!confirm('Pool ki agli photo abhi Instagram par post karein? Ye sabko dikhegi.')) return; const r = await igPost('/ig/daily-now', { kind: 'image', confirm: true }); out.hidden = false; out.textContent = r.text; await refresh(); }, 'ghost', 'zap'),
      igButton('Abhi ek reel post karo', async () => { if (!confirm('Pool ki agli reel abhi Instagram par post karein? Ye sabko dikhegi.')) return; const r = await igPost('/ig/daily-now', { kind: 'reel', confirm: true }); out.hidden = false; out.textContent = r.text; await refresh(); }, 'ghost', 'zap'),
    ]), out,
    el('p', { class: 'dim' }, 'Music: Instagram ka API alag se gaana nahi jodne deta, isliye KIRA ki banayi reels mein music video ke andar hi hota hai. Apni reel bhejo to gaana usme pehle se hona chahiye.'),
  ], null, 'hl');
  return el('div', { class: 'stack' }, main, card('history', 'Autopilot ka record', histBox));
}

// ---------------------------------------------------------------- v5.22 Photo banao / Reel banao (alag alag, Boss ke apne click se)
// A click starts ONE item on the GitHub pipeline. When it is ready it shows here with a preview; posting is a second, separate click. Nothing is posted by "banao".
async function igShowPreview(box, id) {
  box.hidden = false; box.replaceChildren(el('p', { class: 'dim' }, 'Preview aa raha hai...'));
  const r = await getJson('/ig/pool-preview?id=' + encodeURIComponent(id));
  if (r.error || !/^\/igm\/\d+\.(jpg|mp4|mov)\?/.test(String(r.path || ''))) return box.replaceChildren(el('p', { class: 'dim' }, r.error || 'Preview nahi mila.'));
  box.replaceChildren(r.kind === 'video'
    ? el('video', { src: r.path, controls: '', playsinline: '', preload: 'metadata', class: 'ig-preview' })
    : el('img', { src: r.path, alt: 'Banayi hui photo ka preview', class: 'ig-preview', loading: 'lazy' }));
}

// v5.23: "Abhi post karo" for ANY waiting item of the pool (not only the one just made), so an older reel can go out whenever Boss wants.
const igDupPill = (p) => (p.dup ? el('div', {}, el('span', { class: 'pill bad' }, 'Duplicate jaisi'), el('span', { class: 'faint' }, p.pinned ? ' Pin hai, isliye post hogi.' : ' Autopilot ise chhod dega. Zaroorat ho to "Abhi post karo".')) : null);

const igPostNowBtn = (p, after) => igButton('Abhi post karo', async () => {
  const name = p.kind === 'video' ? 'reel' : 'photo';
  if (!confirm(`Ye ${name} (#${p.id}) ABHI Instagram par post karein?\n\nCaption KIRA likhegi (brand + topic ke hisaab se). Ye sabko dikhegi.`)) return;
  const r = await igPost('/ig/daily-now', { kind: p.kind === 'video' ? 'reel' : 'image', pool_id: p.id, confirm: true });
  toast(String(r.text || 'Post ki request chali gayi.').slice(0, 160));
  await after();
}, 'pri sm', 'zap');

async function igMaker(kind, refresh) {
  const isReel = kind === 'reel', name = isReel ? 'Reel' : 'Photo';
  const root = el('div', { class: 'stack' });
  const voice = isReel ? voiceCard('reel') : null; // built once, so a redraw does not lose unsaved sliders
  const topic = el('textarea', { rows: '5', placeholder: isReel ? 'Reel kaisi chahiye, pura likho: kahani, characters, kya bolna hai, offer, mood (khali = KIRA khud chunegi)' : 'Photo kaisi chahiye, pura likho (khali = KIRA khud chunegi)', 'aria-label': name + ' ka description', maxlength: '1500' });
  if (igState.seed) { topic.value = igState.seed; igState.seed = ''; }
  const fmt = el('select', { 'aria-label': 'Reel ka style' }, [['auto', 'Auto (kabhi tips, kabhi kahani)'], ['tips', 'Tips: Ara samjhati hai'], ['story', 'Kahani: business story (Raju, Meera, Ara)']].map(([k, t]) => el('option', { value: k }, t)));
  fmt.value = store.get('ig_reel_fmt', 'auto');
  let timer = 0;
  const stop = () => { if (timer) { clearInterval(timer); timer = 0; } };
  const draw = async () => {
    stop();
    const all = await getJson('/ig/manual-status');
    if (all.error) return root.replaceChildren(card(isReel ? 'video' : 'camera', name + ' banao', el('p', { class: 'dim' }, all.error)));
    const st = all[kind] || {}, v = igMakeView(st, all.now || Date.now()), preview = el('div', { class: 'ig-previewbox', hidden: true }), out = el('div', { class: 'pre', hidden: true });
    const redo = async () => { await igPost('/ig/manual-clear', { kind }); await draw(); };
    const make = igButton(name + ' banao', async () => {
      const r = await igPost('/ig/manual-make', { kind, topic: topic.value, format: isReel ? fmt.value : undefined, confirm: true }); if (isReel) store.set('ig_reel_fmt', fmt.value); toast(r.message); await draw();
    }, 'pri', 'zap');
    const body = [];
    body.push(el('p', { class: 'dim' }, isReel
      ? 'KIRA ek nayi reel banayegi: natural Hindi voice (Shorts wali), characters ke saath animated MP4 aur music video ke andar (GitHub par banti hai, 6-12 minute). Ban jaye to yahin dikhegi, post tum apne click se karoge.'
      : 'KIRA ek nayi photo card banayegi (1080×1350, ScaleAra style). GitHub par banti hai, 2-4 minute. Ban jaye to yahin dikhegi, post tum apne click se karoge.'));
    if (!all.configured) body.push(el('p', { class: 'dim' }, 'Ye button abhi band hai: Worker secrets GITHUB_TOKEN, GITHUB_REPO aur INGEST_KEY chahiye, aur GitHub secrets (KIRA_URL, INGEST_KEY, TELEGRAM_BOT_TOKEN, OWNER_CHAT_ID, GEMINI_API_KEY). Steps: docs/INSTAGRAM_DAILY.md. Tab tak \"Link se post\" chalta hai.'));
    if (v.mode === 'idle' || v.mode === 'late') {
      if (v.mode === 'late') body.push(el('p', { class: 'dim' }, v.text), el('div', { class: 'row' }, [igButton('Rukavat hatao, dobara banao', async () => { if (!confirm('Pichhli request hata dein aur nayi shuru karein?')) return; await redo(); }, 'ghost', 'refresh')]));
      else body.push(field('Description (optional)', topic), ...(isReel ? [field('Reel ka style', fmt)] : []), el('div', { class: 'row' }, [make]));
      if (!all.configured) make.disabled = true;
    } else if (v.mode === 'making') {
      body.push(el('div', { class: 'row' }, [el('span', { class: 'pill' }, v.text)]),
        el('p', { class: 'faint' }, 'Ye page khula rakho, ya baad mein aao: ban jaye to Telegram par bhi message aata hai. Page apne-aap check karta rehta hai.'),
        el('div', { class: 'row' }, [igButton('Abhi check karo', async () => draw(), 'ghost', 'refresh'), igButton('Rukavat hatao', async () => { if (!confirm('Is request ko chhod dein? (Agar file baad mein aa gayi to wo normal pool mein jud jayegi.)')) return; await redo(); }, 'ghost', 'x')]));
      timer = setInterval(async () => {
        if (!root.isConnected) return stop();
        try { const n = await getJson('/ig/manual-status'); if (n[kind] && n[kind].state !== 'making') { stop(); await draw(); } } catch { /* try again in 12 s */ }
      }, 12000);
    } else {
      const it = st.item;
      body.push(el('div', { class: 'row' }, [el('span', { class: 'pill ok' }, v.text)]), preview);
      if (it.note) body.push(el('div', { class: 'faint' }, 'Topic: ' + it.note));
      body.push(el('div', { class: 'row' }, [
        igButton('Preview dekho', async () => igShowPreview(preview, it.id), 'ghost', 'eye'),
        igButton('Nayi ' + name + ' bhi banao', async () => { await igPost('/ig/manual-clear', { kind }); await draw(); }, 'ghost', 'plus'),
        igButton('Abhi post karo', async () => {
          if (!confirm(`Ye ${name} ABHI Instagram par post karein?\n\nCaption KIRA likhegi (brand + topic ke hisaab se). Ye sabko dikhegi.`)) return;
          const r = await igPost('/ig/daily-now', { kind: isReel ? 'reel' : 'image', pool_id: it.id, confirm: true });
          out.hidden = false; out.textContent = r.text; toast('Post ki request chali gayi.'); await igPost('/ig/manual-clear', { kind }); stop();
          root.append(igButton('Nayi ' + name + ' banao', async () => draw(), 'ghost', 'plus'));
        }, 'pri', 'zap'),
      ]), out);
      body.push(el('div', { class: 'row' }, [
        igButton('Topic badlo', async () => { const t = prompt('Is post ka topic (caption isi ke hisaab se likhi jayegi).', it.note || ''); if (t === null) return; await igPost('/ig/pool-note', { id: it.id, note: t }); toast('Topic save ho gaya.'); await draw(); }, 'ghost sm', 'note'),
        igButton('Ye pasand nahi, hatao', async () => { if (!confirm('Is ' + name + ' ko hata dein? Fir nayi bana sakte ho.')) return; await igPost('/ig/pool-del', { id: it.id }); await igPost('/ig/manual-clear', { kind }); toast('Hata di.'); await draw(); }, 'ghost sm', 'trash'),
      ]), el('p', { class: 'faint' }, 'Abhi post nahi karni? Chhod do: ye pool mein sabse aage rahegi aur autopilot ke agle samay par jayegi (agar autopilot ON hai).'));
    }
    let more = [];
    try {
      const dd = await getJson('/ig/daily');
      more = (dd.pool || []).filter((x) => x.kind === (isReel ? 'video' : 'image') && !(st.item && st.item.id === x.id));
    } catch { more = []; }
    const poolCard = more.length ? card(isReel ? 'video' : 'camera', `Pool mein pehle se bani ${isReel ? 'reels' : 'photos'} (${more.length})`, [
      el('p', { class: 'dim' }, 'Inme se kisi ko bhi jab man ho tab abhi post kar sakte ho. Baaki autopilot ke samay par jati rahengi.'),
      el('div', { class: 'list' }, more.map((x) => { const prev = el('div', { class: 'ig-previewbox', hidden: true }); return el('div', { class: 'li' }, igThumb(x), el('div', { class: 'body' },
        el('div', {}, x.pinned ? el('span', { class: 'pill ok' }, 'Pehle ye') : null, x.pinned ? ' ' : '', '#' + x.id + ' ', x.note || (isReel ? 'Reel' : 'Photo')), igDupPill(x), prev),
        x.src === 'tg' ? igButton('Dekho', async () => { if (!prev.hidden) { prev.hidden = true; prev.replaceChildren(); return; } await igShowPreview(prev, x.id); }, 'ghost sm', 'eye') : null,
        igPostNowBtn(x, draw),
        igButton('Hatao', async () => { if (!confirm('Ye pool se hata dein?')) return; await igPost('/ig/pool-del', { id: x.id }); await draw(); }, 'ghost sm', 'trash')); })),
    ]) : null;
    root.replaceChildren(card(isReel ? 'video' : 'camera', name + ' banao', body, null, 'hl'), ...(voice ? [voice] : []), ...(poolCard ? [poolCard] : []));
  };
  await draw();
  return root;
}

function igMakeSwitch(refresh, current, onPick) {
  return el('div', { class: 'seg ig-seg', role: 'tablist', 'aria-label': 'Banane ka tareeka' }, IG_MAKE.map(([k, t]) => el('button', { type: 'button', role: 'tab', 'data-v': k, class: current === k ? 'on' : '', onclick: () => onPick(k) }, t)));
}
async function igBanao(refresh) {
  const wrap = el('div', { class: 'stack' }), slot = el('div', { class: 'stack' });
  const paint = async (k) => {
    igState.make = k; store.set('ig_make', k);
    for (const b of sw.children) { const on = b.dataset.v === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    slot.replaceChildren(el('p', { class: 'dim' }, 'Ruko...'));
    try { slot.replaceChildren(k === 'link' ? igComposer(refresh) : await igMaker(k, refresh)); } catch (e) { slot.replaceChildren(el('p', { class: 'dim' }, String((e && e.message) || e))); }
  };
  const sw = igMakeSwitch(refresh, igState.make, paint);
  wrap.append(sw, slot);
  const saved = store.get('ig_make', 'photo');
  await paint(igState.seedKind || (['photo', 'reel', 'link'].includes(saved) ? saved : 'photo'));
  igState.seedKind = '';
  return wrap;
}

// ---------------------------------------------------------------- compose + schedule (link se)
function igComposer(refresh) {
  const kind = el('select', { 'aria-label': 'Post ka type' }, [['image', 'Photo post'], ['reel', 'Reel (video)'], ['story', 'Story'], ['carousel', 'Carousel (2-10 photo/video)']].map(([k, t]) => el('option', { value: k }, t)));
  kind.value = igState.kind;
  const urls = el('textarea', { rows: '3', placeholder: 'https://.../photo.jpg\n(carousel: har link nayi line mein)', 'aria-label': 'Media links', spellcheck: 'false', autocapitalize: 'off' });
  const caption = el('textarea', { rows: '7', placeholder: 'Caption + hashtags (max 2200 akshar, 30 hashtags)', 'aria-label': 'Caption' });
  const count = el('div', { class: 'faint' }, '0 / 2200');
  const checks = el('div', { class: 'row ig-check', 'aria-live': 'polite' });
  const hint = el('p', { class: 'dim', hidden: true }, 'Reel: 9:16 (1080×1920), 3 se 90 second, .mp4 ya .mov. Instagram ka API gaana alag se nahi jodta, isliye music video ke andar hi hona chahiye.');
  const paint = () => {
    const n = igTagList(caption.value).length;
    count.textContent = `${caption.value.length} / 2200 · hashtags ${n}/30`;
    hint.hidden = kind.value !== 'reel';
    checks.replaceChildren(...igCheck(kind.value, urls.value, caption.value).map(([ok, t]) => el('span', { class: 'pill' + (ok ? ' ok' : '') }, (ok ? '✓ ' : '! ') + t)));
  };
  const setCaption = (t) => { caption.value = t; paint(); };
  kind.addEventListener('change', () => { igState.kind = kind.value; paint(); });
  caption.addEventListener('input', paint); urls.addEventListener('input', paint);

  // hashtag sets: tap = add to the caption (never past 30). Own sets live only in this browser.
  const tagBox = el('div', { class: 'chips ig-tags' });
  let sets = igLoadTags();
  const addTags = (text, name) => {
    const r = igAddTags(caption.value, text);
    if (r.added) setCaption(r.text);
    toast(r.added ? `${r.added} hashtag jude${r.full ? ' (30 ki limit)' : ''}.` : r.full ? '30 hashtag ho chuke.' : name + ' ke hashtag pehle se hain.', r.added ? undefined : 'bad');
  };
  const paintTags = () => {
    tagBox.replaceChildren(...sets.map((o) => {
      const chip = el('button', { class: 'chip', type: 'button', title: o.t, onclick: () => addTags(o.t, o.n) }, `${o.n} (${igTagList(o.t).length})`);
      if (!o.c) return chip;
      const del = el('button', { class: 'chip ig-x', type: 'button', 'aria-label': o.n + ' hatao', onclick: () => { if (!confirm(`"${o.n}" set hatayein?`)) return; sets = sets.filter((x) => x !== o); igSaveTags(sets); paintTags(); } }, '×');
      return el('span', { class: 'chip-wrap' }, chip, del);
    }));
  };
  paintTags();

  // AI caption: split into options, each can be used or copied alone
  const topic = el('input', { placeholder: 'Caption ka topic (jaise: Website 1,999 se, NFC tag launch)', 'aria-label': 'Caption topic', maxlength: '300' });
  if (igState.seed) { topic.value = igState.seed; igState.seed = ''; }
  const ideas = el('div', { class: 'stack', hidden: true });
  const showIdeas = (text) => {
    const { options, tags } = igParseCaption(text);
    ideas.hidden = false; ideas.replaceChildren();
    options.forEach((o, i) => ideas.append(el('div', { class: 'ig-opt' }, [
      el('div', { class: 'faint' }, `Option ${i + 1}`), el('div', { class: 'pre' }, o),
      el('div', { class: 'row' }, [
        igButton('Ye use karo', async () => { setCaption(tags.length ? o + '\n\n' + tags.slice(0, 8).join(' ') : o); toast('Caption box mein daal diya.'); }, 'pri', 'check'),
        igButton('Copy', async () => igCopy(o, 'Caption'), 'ghost', 'copy'),
      ])])));
    if (tags.length) ideas.append(el('div', { class: 'ig-opt' }, [
      el('div', { class: 'faint' }, `Hashtag (${tags.length})`), el('div', { class: 'ig-tagline' }, tags.join(' ')),
      el('div', { class: 'row' }, [
        igButton('Caption mein jodo', async () => addTags(tags.join(' '), 'AI'), 'ghost', 'plus'),
        igButton('Copy', async () => igCopy(tags.join(' '), 'Hashtag'), 'ghost', 'copy'),
      ])]));
    if (!options.length && !tags.length) ideas.append(el('div', { class: 'pre' }, String(text || '')));
  };

  const whenIn = el('input', { type: 'datetime-local', 'aria-label': 'Kab post karni hai' });
  const quick = el('div', { class: 'chips ig-tags' }, [['Shaam 7:30', 0, 19, 30], ['Dopahar 12:30', 1, 12, 30], ['Kal shaam 7:30', 1, 19, 30]].map(([t, off, h, m]) =>
    el('button', { class: 'chip', type: 'button', onclick: () => { const x = igSlot(off, h, m); whenIn.value = igLocalInput(x); toast('Samay: ' + when(x.getTime())); } }, t)));
  const feed = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Reel feed mein bhi dikhao' });
  const status = el('div', { class: 'dim' });
  paint();
  return card('plus', 'Nayi post / Reel', [
    el('p', { class: 'dim' }, 'Instagram file khud download karta hai, isliye photo/video ka public https link chahiye (apna server, Drive/Dropbox direct link, GitHub raw ...). Reel ke liye .mp4/.mov. Seedha upload baad mein jod sakte hain.'),
    field('Type', kind), hint, field('Media link(s)', urls),
    field('Caption', caption), count, checks,
    el('div', { class: 'row' }, [
      igButton('Caption copy', async () => { if (!caption.value.trim()) throw new Error('Caption khali hai.'); await igCopy(caption.value, 'Caption'); }, 'ghost', 'copy'),
      igButton('Hashtag copy', async () => { const t = igTagList(caption.value).join(' '); if (!t) throw new Error('Caption mein hashtag nahi hain.'); await igCopy(t, 'Hashtag'); }, 'ghost', 'copy'),
    ]),
    el('div', { class: 'lbl' }, 'Hashtag set (tap karo, caption mein jud jayega)'), tagBox,
    el('div', { class: 'row' }, [igButton('Caption ke hashtag set mein save karo', async () => {
      const tags = igTagList(caption.value); if (!tags.length) throw new Error('Pehle caption mein hashtag likho.');
      const name = (prompt('Is set ka naam (jaise: Diwali)') || '').trim().slice(0, 24); if (!name) return;
      if (sets.filter((o) => o.c).length >= 8) throw new Error('8 se zyada apne set nahi ban sakte. Pehle ek hatao.');
      sets.push({ n: name, t: tags.join(' '), c: 1 }); igSaveTags(sets); paintTags(); toast('Set save ho gaya.');
    }, 'ghost', 'plus')]),
    el('div', { class: 'two' }, [field('AI se caption idea', topic), el('div', { class: 'row' }, [igButton('Caption likho', async () => {
      const r = await igPost('/ig/caption', { topic: topic.value, kind: kind.value === 'reel' ? 'reel' : 'post' });
      showIdeas(r.text); toast('Ideas neeche hain. Pasand wala "Ye use karo" se daalo.');
    }, 'ghost', 'zap')])]),
    ideas,
    field('Kab (khali = abhi)', whenIn), quick,
    el('p', { class: 'faint' }, 'Shaam 7 se 9 baje aam taur par achha rehta hai, par apne followers kab active hote hain wo Instagram Insights mein dekh lo.'),
    el('label', { class: 'row' }, feed, el('span', {}, 'Reel ko main feed mein bhi dikhao')),
    status,
    el('div', { class: 'row' }, [igButton('Post karo', async () => {
      const text = caption.value.trim();
      if (!confirm(`${kind.value.toUpperCase()} ${whenIn.value ? 'schedule' : 'ABHI post'} karni hai?\n\n${text.slice(0, 300) || '(caption khali)'}\n\nYe sabko dikhegi.`)) return;
      const r = await igPost('/ig/post', { kind: kind.value, urls: urls.value, caption: text, when: whenIn.value ? new Date(whenIn.value).toISOString() : '', share_to_feed: feed.checked, confirm: true });
      status.textContent = r.message + (r.permalink ? ' ' + r.permalink : '');
      toast(r.message, r.ok ? undefined : 'bad');
      if (r.ok) { urls.value = ''; setCaption(''); await refresh(); }
    }, 'pri', 'check')]),
  ]);
}

const igFilter = { q: 'all' };
async function igQueueCard(refresh) {
  const d = await getJson('/ig/posts?limit=40');
  const all = d.items || [];
  if (d.error || !all.length) return card('calendar', 'Queue', el('p', { class: 'dim' }, d.error || 'Koi schedule ki hui post nahi hai.'));
  const OPEN = ['queued', 'creating', 'processing', 'publishing'];
  const FILTERS = [['all', 'Sab'], ['open', 'Line mein'], ['published', 'Ho gayi'], ['failed', 'Fail']];
  const pick = (p) => igFilter.q === 'all' || (igFilter.q === 'open' && OPEN.includes(p.status)) || (igFilter.q === 'published' && p.status === 'published') || (igFilter.q === 'failed' && (p.status === 'failed' || p.status === 'cancelled'));
  const bar = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Queue filter' }, FILTERS.map(([k, t]) => {
    const n = all.filter((p) => k === 'all' ? true : (k === 'open' ? OPEN.includes(p.status) : k === 'published' ? p.status === 'published' : (p.status === 'failed' || p.status === 'cancelled'))).length;
    return el('button', { type: 'button', role: 'tab', class: igFilter.q === k ? 'on' : '', onclick: () => { igFilter.q = k; refresh(); } }, `${t} (${n})`);
  }));
  const list = all.filter(pick).map((p) => {
    const link = igSafeLink(p.permalink);
    const queued = p.status === 'queued';
    const cap = el('textarea', { rows: '6', 'aria-label': 'Caption badlo', maxlength: '2200' }); cap.value = p.caption || '';
    const whenIn = el('input', { type: 'datetime-local', 'aria-label': 'Naya samay' }); whenIn.value = igLocalInput(new Date(p.run_at));
    const count = el('div', { class: 'faint' }, '');
    const paint = () => { count.textContent = `${cap.value.length} / 2200 · hashtags ${igTagList(cap.value).length}/30`; };
    cap.addEventListener('input', paint); paint();
    const edit = el('div', { class: 'ig-edit', hidden: true }, [
      field('Caption', cap), count, field('Samay', whenIn),
      el('div', { class: 'row' }, [
        igButton('Badlav save karo', async () => {
          if (!confirm('Is post ka caption/samay badlein?\n\n' + cap.value.trim().slice(0, 300))) return;
          await igPost('/ig/post-edit', { id: p.id, caption: cap.value, when: whenIn.value ? new Date(whenIn.value).toISOString() : '', confirm: true });
          toast('Post badal di.'); await refresh();
        }, 'pri', 'check'),
        igButton('Caption copy', async () => igCopy(cap.value, 'Caption'), 'ghost', 'copy'),
      ]),
    ]);
    const urls = (p.urls || []).filter((u) => /^https:\/\//i.test(String(u)));
    return el('div', { class: 'li' }, igQueueThumb(p), el('div', { class: 'body' },
      el('div', {}, el('span', { class: 'pill ' + (p.status === 'published' ? 'ok' : p.status === 'failed' ? 'bad' : '') }, IG_STATUS[p.status] || p.status), ' ', p.kind, ' · ', when(p.run_at), p.tries ? el('span', { class: 'faint' }, ` · ${p.tries} koshish`) : null),
      el('div', { class: 'faint' }, (p.caption || '').split('\n')[0].slice(0, 140)),
      p.error ? el('div', { class: 'faint' }, p.error) : null,
      el('div', { class: 'row' }, [
        link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Instagram par dekho') : null,
        queued ? igButton('Badlo', async () => { edit.hidden = !edit.hidden; }, 'ghost sm', 'edit') : igButton('Caption dekho', async () => { edit.hidden = !edit.hidden; }, 'ghost sm', 'note'),
        queued ? igButton('Abhi post karo', async () => {
          if (!confirm('Ye post ABHI Instagram par daal dein?\n\n' + (p.caption || '').slice(0, 300) + '\n\nYe sabko dikhegi.')) return;
          const r = await igPost('/ig/post-now', { id: p.id, confirm: true }); toast(r.message, r.ok ? undefined : 'bad'); await refresh();
        }, 'pri sm', 'zap') : null,
        queued ? igButton('Cancel', async () => { if (!confirm('Cancel karein? Iski photo/reel pool mein sabse aage wapas chali jayegi.')) return; await igPost('/ig/post-cancel', { id: p.id }); toast('Cancel kar di. Media pool mein wapas.'); await refresh(); }, 'ghost sm', 'x') : null,
        queued ? igButton('Cancel + dusri media', async () => { if (!confirm('Cancel karke is slot ke liye pool ki agli media se nayi post banayein?')) return; await igPost('/ig/post-cancel', { id: p.id, redo: true }); toast('Cancel. Agle 5 minute mein dusri media se banegi.'); await refresh(); }, 'ghost sm', 'refresh') : null,
        p.retry ? igButton('Dobara try karo', async () => { if (!confirm('Ye post dobara koshish karein? (Abhi tak Instagram par gayi nahi.)')) return; const r = await igPost('/ig/post-retry', { id: p.id, confirm: true }); toast(r.message); await refresh(); }, 'pri sm', 'refresh') : null,
      ]),
      urls.length ? el('div', { class: 'faint' }, `Media: ${urls.length} link · ${urls[0].replace(/^https:\/\//, '').slice(0, 50)}`) : null,
      edit));
  });
  return card('calendar', 'Queue aur history', [bar, list.length ? el('div', { class: 'list' }, list) : el('p', { class: 'dim' }, 'Is filter mein kuch nahi.')]);
}

// ---------------------------------------------------------------- recent posts, numbers, comments
function igPostsCard(media, err, profile, go) {
  const followers = profile && Number(profile.followers) > 0 ? Number(profile.followers) : 0;
  const best = media.length ? media.reduce((a, m) => (igEngage(m) > igEngage(a) ? m : a), media[0]) : null;
  const box = el('div', { class: 'list' });
  const summary = el('div', { class: 'ig-sum' });
  const reels = media.filter((m) => igKind(m) === 'Reel'), left = el('p', { class: 'dim' });
  const countCovers = () => { const done = igCoverDone(), n = reels.filter((m) => !done.has(String(m.id))).length; left.textContent = n ? `Purani reels ke cover: ${n} baaki. Roz 1-2 karo, har reel ke neeche "Naya cover".` : 'Sab reels ke cover ho gaye.'; };
  countCovers();
  const sortBar = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Posts ka order' });
  // average likes + comments per type: which format works better for this page
  const types = new Map();
  for (const m of media) { const k = igKind(m), x = types.get(k) || { n: 0, sum: 0 }; x.n += 1; x.sum += igEngage(m); types.set(k, x); }
  for (const [k, x] of types) summary.append(igStat(`${k} ka average (like + comment)`, Math.round(x.sum / x.n)));
  const render = () => {
    box.replaceChildren();
    if (!media.length) return box.append(el('p', { class: 'dim' }, err || 'Abhi koi post nahi mili.'));
    const list = igState.sort === 'best' ? [...media].sort((a, b) => igEngage(b) - igEngage(a)) : media;
    for (const m of list) {
      const img = igSafeImg(m.thumb || (m.type === 'IMAGE' || m.type === 'CAROUSEL_ALBUM' ? m.url : ''));
      const link = igSafeLink(m.link);
      const out = el('div', { class: 'pre', hidden: true });
      const cm = el('div', { class: 'stack', hidden: true });
      const er = followers ? (igEngage(m) / followers * 100).toFixed(1) + '% engagement' : '';
      const cover = igKind(m) === 'Reel' ? igCoverBox(m, () => { countCovers(); render(); }) : null;
      box.append(el('div', { class: 'li' }, el('div', { class: 'body' },
        el('div', { class: 'row ig-post' }, [el('div', { class: 'ig-coverbox' }, img ? el('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', class: 'ig-cover' }) : icon(cover ? 'video' : 'camera')),
          el('div', {}, el('div', {}, (m.caption || '(bina caption)').slice(0, 110)),
            el('div', { class: 'faint' }, `${igKind(m)} · ${when(m.ts)} · ${igNum(m.likes)} like · ${igNum(m.comments)} comment${er ? ' · ' + er : ''}`),
            m === best && media.length > 1 && igEngage(m) > 0 ? el('span', { class: 'pill ok' }, 'Sabse achhi') : null)]),
        el('div', { class: 'row' }, [
          igButton('Numbers', async () => { const r = await send('/ig/insights?media_id=' + encodeURIComponent(m.id), 'GET'); const i = r.insights || {}; out.hidden = false; out.textContent = Object.keys(i).length ? Object.entries(i).map(([k, x]) => `${k}: ${igNum(x)}`).join('\n') : (r.error || 'Is post ke numbers abhi nahi aaye.'); }, 'ghost', 'chart'),
          igButton('Comments', async () => { cm.hidden = !cm.hidden; if (!cm.hidden && !cm.childNodes.length) await igLoadComments(cm, m.id); }, 'ghost', 'chat'),
          m.caption ? igButton('Caption copy', async () => igCopy(m.caption, 'Caption'), 'ghost', 'copy') : null,
          m.caption && go ? igButton('Isi jaisa banao', async () => {
            const kind = igKind(m) === 'Reel' || igKind(m) === 'Video' ? 'reel' : 'photo';
            if (!confirm(`Is post jaisi nayi ${kind === 'reel' ? 'reel' : 'photo'} abhi banayein?\n\n(Sirf banegi, post tum apne click se karoge.)`)) return;
            const r = await igPost('/ig/manual-make', { kind, topic: '', like: String(m.caption).slice(0, 1500), confirm: true });
            toast(r.message); igState.seedKind = kind; await go('banao'); window.scrollTo({ top: 0, behavior: 'smooth' });
          }, 'ghost', 'zap') : null,
          cover ? igButton(igCoverDone().has(String(m.id)) ? 'Cover dobara' : 'Naya cover', async () => { cover.hidden = !cover.hidden; }, 'ghost', 'camera') : null,
          link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Kholo') : null,
        ]), out, cm, cover)));
    }
  };
  for (const [k, label] of [['latest', 'Naye pehle'], ['best', 'Sabse achhi pehle']]) sortBar.append(el('button', { type: 'button', role: 'tab', 'data-v': k, class: igState.sort === k ? 'on' : '', onclick: () => { igState.sort = k; for (const b of sortBar.children) b.classList.toggle('on', b.dataset.v === k); render(); } }, label));
  render();
  const learned = el('div', { class: 'pre', hidden: true });
  return card('video', 'Latest posts', [el('div', { class: 'row' }, [igButton('Page aur trend research dekho', async () => { const r = await getJson('/ig/research'); learned.hidden = false; learned.textContent = r.text || r.error || 'Abhi research ke liye data nahi hai.'; }, 'ghost', 'chart')]), learned, reels.length ? left : null, media.length ? summary : null, media.length > 1 ? sortBar : null, box], null);
}

async function igLoadComments(box, mediaId) {
  const r = await getJson('/ig/comments?media_id=' + encodeURIComponent(mediaId));
  box.replaceChildren();
  if (r.error) return box.append(el('p', { class: 'dim' }, r.error));
  if (!r.items.length) return box.append(el('p', { class: 'dim' }, 'Koi comment nahi.'));
  const act = async (c, action, text) => { await igPost('/ig/comment-act', { comment_id: c.id, action, text, confirm: true }); toast('Ho gaya.'); box.replaceChildren(); await igLoadComments(box, mediaId); };
  for (const c of r.items) {
    const reply = el('input', { placeholder: 'Reply likho', 'aria-label': 'Reply', maxlength: '600' });
    box.append(el('div', { class: 'li' }, el('div', { class: 'body' },
      el('div', {}, el('b', {}, '@' + c.username), c.replied ? ' ✓ reply ho chuka' : '', c.hidden ? ' (chhupa hua)' : ''),
      el('div', { class: 'pre' }, c.text),
      el('div', { class: 'row' }, [reply,
        igButton('Reply', async () => { if (!reply.value.trim()) return toast('Reply likho.', 'bad'); if (!confirm('Ye reply sabko dikhega:\n\n' + reply.value.trim())) return; await act(c, 'reply', reply.value); }, 'pri'),
        igButton(c.hidden ? 'Dikhao' : 'Chhupao', async () => act(c, c.hidden ? 'show' : 'hide'), 'ghost'),
        igButton('Delete', async () => { if (!confirm('Comment hamesha ke liye delete? (wapas nahi aayega)')) return; await act(c, 'delete'); }, 'ghost', 'trash'),
      ]))));
  }
}

// ---------------------------------------------------------------- automation
async function igAutoCard(refresh) {
  const a = await getJson('/ig/auto');
  if (a.error) return card('zap', 'Auto-reply', el('p', { class: 'dim' }, a.error));
  const words = el('input', { placeholder: 'shabd: price, rate, kitne ka', 'aria-label': 'Comment mein ye shabd ho to', maxlength: '200' });
  const reply = el('textarea', { rows: '3', placeholder: 'Jawab: Hi {name}! Details DM mein bhej di hain. | Thanks {name}, price bio mein hai', 'aria-label': 'Jawab', maxlength: '600' });
  const rules = a.rules || [];
  let editing = 0;
  const mode = el('div', { class: 'faint' }, '');
  const saveBtn = igButton('Rule jodo', async () => {
    if (editing) { await igPost('/ig/rule-edit', { id: editing, words: words.value, reply: reply.value }); toast('Rule badal diya.'); }
    else { await igPost('/ig/rule-add', { words: words.value, reply: reply.value }); toast('Rule jud gaya.'); }
    await refresh();
  }, 'pri', 'plus');
  const startEdit = (r) => { editing = r.id; words.value = r.words; reply.value = r.reply; mode.textContent = `Rule #${r.id} badal rahe ho. Neeche "Save" dabao.`; saveBtn.replaceChildren('Rule save karo'); words.focus(); };

  // test box: type a comment, see which rule would answer and with what. Nothing is sent.
  const sample = el('input', { placeholder: 'Test comment likho: "bhai price kya hai?"', 'aria-label': 'Test comment', maxlength: '300' });
  const verdict = el('div', { class: 'pre', hidden: true });
  const test = igButton('Test karo (kuch bhejta nahi)', async () => {
    const r = await igPost('/ig/rule-test', { text: sample.value });
    verdict.hidden = false;
    verdict.textContent = [
      r.rule ? `Rule chalega: "${r.rule.words}"` : 'Koi rule match nahi hua, reply nahi jayega.',
      r.rule ? 'Jawab (ek random chunega):\n- ' + r.all.join('\n- ') : '',
      r.spam ? (r.hides ? 'Ye spam jaisa hai: CHHUPA diya jayega.' : 'Ye spam jaisa hai (chhupane ka switch band hai, kuch nahi hoga).') : 'Spam jaisa nahi hai.',
    ].filter(Boolean).join('\n\n');
  }, 'ghost', 'check');

  return card('zap', 'Automatic comment reply', [
    el('p', { class: 'dim' }, 'Har 15 minute mein KIRA naye comments dekhti hai (latest 5 posts). Jis comment mein tumhare rule ka shabd mile, usko tumhara likha jawab milta hai. AI nahi chalta, sirf tumhare rules. Pehle se purane comments par reply nahi jata.'),
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'Rules se auto-reply'), el('div', { class: 'faint' }, `Roz ki limit ${a.cap} reply (spam jaisa na dikhe isliye)`)), igSwitch(a.reply, async (on) => { await igPost('/ig/auto', { what: 'reply', on }); })),
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'Spam comment chhupao'), el('div', { class: 'faint' }, 'Link, "DM me", "earn money" jaise comments hide honge (delete nahi, wapas dikha sakte ho)')), igSwitch(a.hide, async (on) => { await igPost('/ig/auto', { what: 'hide', on }); })),
    el('div', { class: 'lbl' }, `Rules (${rules.length}/30)`),
    rules.length ? el('div', { class: 'list' }, rules.map((r) => el('div', { class: 'li' }, el('div', { class: 'body' },
      el('div', {}, el('b', {}, r.words)), el('div', { class: 'faint' }, r.reply), el('div', { class: 'faint' }, `${r.hits} baar chala${r.active ? '' : ' · band hai'}`)),
      igSwitch(!!r.active, async (on) => { await igPost('/ig/rule-act', { id: r.id, action: on ? 'on' : 'off' }); }),
      igButton('Badlo', async () => startEdit(r), 'ghost sm', 'edit'),
      igButton('Hatao', async () => { if (!confirm('Ye rule hatayein?')) return; await igPost('/ig/rule-act', { id: r.id, action: 'delete' }); await refresh(); }, 'ghost sm', 'trash')))) : el('p', { class: 'dim' }, 'Abhi koi rule nahi.'),
    field('Rule: ye shabd aaye to (comma se alag)', words), field('Ye jawab do ({name} = @username, " | " se kai jawab, ek random)', reply), mode,
    el('div', { class: 'row' }, [
      saveBtn,
      igButton('Abhi comments check karo', async () => { const r = await igPost('/ig/auto-run', {}); toast(`${r.checked} naye comment dekhe, ${r.replied} reply, ${r.hidden} chhupaye.`); }, 'ghost', 'refresh'),
    ]),
    el('div', { class: 'lbl' }, 'Rules ko test karo'),
    field('Koi comment likho, dekho kya hoga', sample), el('div', { class: 'row' }, [test]), verdict,
  ]);
}
