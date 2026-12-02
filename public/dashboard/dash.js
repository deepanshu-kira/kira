'use strict';
// KIRA command center. Every piece of text from the server (mail subjects, comments, audit details) is untrusted, so it is only ever
// inserted with textContent, never as HTML.
const $ = (id) => document.getElementById(id);
const KEY = 'kira_token';
const token = () => localStorage.getItem(KEY);

function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); }
  for (const k of kids) n.append(k);
  return n;
}
async function api(path, opts = {}) {
  const res = await fetch('/app' + path, { ...opts, headers: { authorization: 'Bearer ' + token(), ...(opts.headers || {}) } });
  if (res.status === 401) { localStorage.removeItem(KEY); show(); throw new Error('login chahiye'); }
  return res;
}
const getJson = async (p) => (await api(p)).json();
const send = async (p, method, body) => (await api(p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();

const TABS = {
  Status: async (v) => {
    const s = await getJson('/state');
    v.append(el('div', { class: 'card' }, `Samay: ${s.time}\nQuiet hours: ${s.quiet}\nGoogle: ${s.google}\nAI aaj: Gemini ${s.ai.gemini}, Groq ${s.ai.groq}\nYouTube quota units: ${s.yt_units}\nSTOP mode: ${s.stopped ? 'ON' : 'off'}`));
    v.append(el('div', { class: 'row' }, el('button', { class: s.stopped ? 'go' : 'no', onclick: async () => { await send('/stop', 'POST', { on: !s.stopped }); openTab('Status'); } }, s.stopped ? 'KIRA START' : 'KIRA STOP')));
    const h = await getJson('/health');
    v.append(el('div', { class: 'card' }, h.lines.join('\n') + (h.problems.length ? '\n\n' + h.problems.map((x) => '⚠ ' + x).join('\n') : '\n\nSab theek lag raha hai.')));
    v.append(el('h3', {}, 'Reminders'));
    for (const r of s.reminders) v.append(el('div', { class: 'card' }, `${r.due}: ${r.text}`));
    if (!s.reminders.length) v.append(el('p', { class: 'dim' }, 'Koi pending reminder nahi.'));
  },
  Approvals: async (v) => {
    const { pending } = await getJson('/approvals');
    if (!pending.length) v.append(el('p', { class: 'dim' }, 'Koi approval pending nahi.'));
    for (const p of pending) {
      const msg = el('div', { class: 'msg' });
      const act = (verb) => async () => { msg.textContent = (await send(`/approvals/${p.id}/${verb}`, 'POST', {})).say || ''; setTimeout(() => openTab('Approvals'), 1200); };
      v.append(el('div', { class: 'card' }, p.preview, el('div', { class: 'row' }, el('button', { class: 'go', onclick: act('approve') }, 'Approve'), el('button', { class: 'no', onclick: act('reject') }, 'Reject')), msg));
    }
  },
  Feed: async (v) => {
    const { items } = await getJson('/feed');
    for (const i of items) v.append(el('div', { class: 'card' }, el('div', { class: 'dim' }, `${new Date(i.ts).toLocaleString('en-IN')} - ${i.kind}`), i.text));
    if (!items.length) v.append(el('p', { class: 'dim' }, 'Abhi kuch nahi aaya.'));
  },
  Mail: async (v) => {
    const r = await (await api('/mail')).json();
    if (r.error) return v.append(el('p', { class: 'err' }, r.error));
    for (const m of r.items) v.append(el('div', { class: 'card' }, `${m.from}\n${m.subject}`));
    if (!r.items.length) v.append(el('p', { class: 'dim' }, 'Koi unread mail nahi.'));
    if (r.hidden) v.append(el('p', { class: 'dim' }, `${r.hidden} sensitive mail chhupayi gayi.`));
  },
  Portfolio: async (v) => {
    v.append(el('p', { class: 'dim' }, 'REAL portfolio fixed template se aata hai, AI ke bina.'));
    const box = el('div', { class: 'card' }, 'Dekhne ke liye button dabao.');
    v.append(box, el('button', { class: 'go', onclick: async () => { box.textContent = (await getJson('/portfolio')).text; } }, 'Portfolio dikhao'));
  },
  Memory: async (v) => {
    const ta = el('textarea', { rows: '2', placeholder: 'Kuch yaad rakhwana hai...' });
    v.append(ta, el('div', { class: 'row' }, el('button', { class: 'go', onclick: async () => { await send('/facts', 'POST', { text: ta.value }); openTab('Memory'); } }, 'Save')));
    const { items } = await getJson('/facts');
    for (const f of items) v.append(el('div', { class: 'card' }, `#${f.id} [${f.category}] ${f.text}`, el('div', { class: 'row' }, el('button', { class: 'no', onclick: async () => { if (confirm('Ye yaad mita doon?')) { await api('/facts/' + f.id, { method: 'DELETE' }); openTab('Memory'); } } }, 'Delete'))));
  },
  Meetings: async (v) => {
    const { items } = await getJson('/meetings');
    for (const m of items) v.append(el('div', { class: 'card' }, el('div', { class: 'dim' }, `${new Date(m.ts).toLocaleString('en-IN')} - ${m.title}`), m.summary + (m.actions.length ? '\n\nKaam:\n- ' + m.actions.join('\n- ') : '')));
    if (!items.length) v.append(el('p', { class: 'dim' }, 'Abhi koi meeting summary nahi. Phone app ka Meeting mode use karo.'));
  },
  Audit: async (v) => {
    const { items } = await getJson('/audit');
    for (const a of items) v.append(el('div', { class: 'card' }, `${new Date(a.ts).toLocaleString('en-IN')} | ${a.tool} ${a.level} ${a.status}${a.detail ? '\n' + a.detail : ''}`));
  },
  Devices: async (v) => {
    const { items, me } = await getJson('/devices');
    for (const d of items) v.append(el('div', { class: 'card' }, `${d.id} | ${d.name}${d.id === me ? ' (ye browser)' : ''}${d.revoked ? ' | HATAYA GAYA' : ''}`, d.revoked ? '' : el('div', { class: 'row' }, el('button', { class: 'no', onclick: async () => { if (confirm('Is device ko hata doon?')) { await api('/devices/' + d.id, { method: 'DELETE' }); openTab('Devices'); } } }, 'Revoke'))));
    v.append(el('div', { class: 'row' }, el('button', { onclick: () => { localStorage.removeItem(KEY); show(); } }, 'Is browser se logout')));
  },
  Backup: async (v) => {
    const msg = el('p', { class: 'msg' });
    v.append(el('p', { class: 'dim' }, 'Backup mein yaadein, reminders, watchlist, rules, holidays, meetings aur kuch settings hain. Koi secret ya Google token nahi. Har Sunday 03:30 par Telegram par bhi aata hai.'));
    v.append(el('div', { class: 'row' }, el('button', { class: 'go', onclick: async () => {
      const blob = await (await api('/export')).blob();
      const a = el('a', { href: URL.createObjectURL(blob), download: 'kira-backup.json' }); document.body.append(a); a.click(); a.remove();
    } }, 'Backup download')));
    const file = el('input', { type: 'file', accept: '.json,application/json' });
    v.append(el('h3', {}, 'Restore'), file, el('div', { class: 'row' }, el('button', { class: 'no', onclick: async () => {
      if (!file.files[0] || !confirm('Backup se missing cheezen jod doon? (kuch delete nahi hoga)')) return;
      const r = await api('/restore', { method: 'POST', body: await file.files[0].text() });
      const j = await r.json(); msg.textContent = j.say || j.error || '';
    } }, 'Restore karo')), msg);
  },
};

async function openTab(name) {
  const v = $('view'); v.replaceChildren(el('p', { class: 'dim' }, 'Load ho raha hai...'));
  for (const b of $('tabs').children) b.classList.toggle('on', b.textContent === name);
  const out = el('div');
  try { await TABS[name](out); } catch (e) { out.append(el('p', { class: 'err' }, String(e.message || e))); }
  v.replaceChildren(out);
}
function show() {
  const on = !!token();
  $('login').hidden = on; $('app').hidden = !on;
  if (on && !$('tabs').children.length) { for (const n of Object.keys(TABS)) $('tabs').append(el('button', { onclick: () => openTab(n) }, n)); }
  if (on) openTab('Status');
}
$('pairBtn').addEventListener('click', async () => {
  const res = await fetch('/app/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('code').value, name: 'Dashboard' }) });
  const j = await res.json().catch(() => ({}));
  if (j.token) { localStorage.setItem(KEY, j.token); show(); } else { $('loginMsg').className = 'msg err'; $('loginMsg').textContent = j.error || 'Nahi jud paya.'; }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => undefined);
show();
