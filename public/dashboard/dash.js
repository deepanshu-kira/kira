'use strict';
// KIRA command center v3.
// Safety rule of this file: every piece of text from the server (mail subjects, comments, audit details, chat) is untrusted, so it is only
// ever inserted with textContent / text nodes, never as markup. Icons are built from fixed path data with createElementNS.
const $ = (id) => document.getElementById(id);
const KEY = 'kira_token';
const store = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
const token = () => store.get(KEY);
const SVGNS = 'http://www.w3.org/2000/svg';

// ---- tiny DOM helper: el('div', {class:'x', onclick:fn}, 'text', node, [more]) ----
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') n[k] = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (k) => { if (k === null || k === undefined || k === false) return; if (Array.isArray(k)) k.forEach(add); else n.append(typeof k === 'number' ? String(k) : k); };
  kids.forEach(add);
  return n;
}

// ---- icons (24x24 line icons, fixed path data) ----
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  terminal: 'm4 17 6-6-6-6M12 19h8',
  cpu: 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9h6v6H9z',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM9 12l2 2 4-4',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  mail: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM22 7l-10 7L2 7',
  trending: 'm22 7-8.5 8.5-5-5L2 17M16 7h6v6',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  heart: 'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 22l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v3',
  send: 'm22 2-11 11M22 2l-7 20-4-9-9-4z',
  volume: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14',
  mute: 'M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0zM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12 5 5L20 7',
  x: 'M18 6 6 18M6 6l12 12',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  pushpin: 'M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  refresh: 'M21 12a9 9 0 0 1-15.5 6.3L3 16M3 12A9 9 0 0 1 18.5 5.7L21 8M21 3v5h-5M3 21v-5h5',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  up: 'm18 15-6-6-6 6',
  arrowdown: 'M12 5v14M19 12l-7 7-7-7',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  calendar: 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM16 2v4M8 2v4M3 10h18',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  flame: 'M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 2-2 3-3 3 0-4-1-7-4-9 0 4-4 6-4 12 0 4 3 8 7 8z',
  note: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h8M8 12h8M8 16h5',
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z',
  user: 'M20 21a8 8 0 0 0-16 0M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  upload: 'M12 15V3M7 8l5-5 5 5M4 21h16',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 16v-5M12 8h.01',
  command: 'M15 9V6a3 3 0 1 1 3 3zM15 9H9m6 0v6M9 9V6a3 3 0 1 0-3 3zM9 9v6m0 0H6a3 3 0 1 0 3 3zm0 0h6m0 0h3a3 3 0 1 1-3 3z',
  power: 'M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0',
  sparkles: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H5a2 2 0 0 1-2-2zM16 14h2',
  camera: 'M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  timer: 'M10 2h4M12 14l3-3M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  tasks: 'M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  gift: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z',
  video: 'M3 8h12v8H3zM15 12l6-4v8l-6-4z',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  external: 'M14 4h6v6M10 14 20 4M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
  sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9z',
};
function icon(name, extra) {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico' + (extra ? ' ' + extra : '')); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', ICONS[name] || ICONS.info); s.append(p);
  return s;
}
const ibtn = (name, label, onclick, cls = '') => el('button', { class: 'btn icon ' + cls, type: 'button', 'aria-label': label, title: label, onclick }, icon(name));
const btn = (label, onclick, cls = '', ic) => el('button', { class: 'btn ' + cls, type: 'button', onclick }, ic ? icon(ic) : null, label);

// ---- formatting ----
const rs = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const when = (ts) => new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const hhmm = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const ago = (t) => { if (!t) return '-'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'abhi' : m < 90 ? m + ' min pehle' : m < 1800 ? Math.round(m / 60) + ' ghante pehle' : Math.round(m / 1440) + ' din pehle'; };
const initial = (s) => (String(s || '?').replace(/[^\p{L}\p{N}]/gu, '').charAt(0) || '?').toUpperCase();

// ---- API ----
async function api(path, opts = {}) {
  let res;
  try { res = await fetch('/app' + path, { ...opts, headers: { authorization: 'Bearer ' + token(), ...(opts.headers || {}) } }); }
  catch { throw new Error('Internet ya server se connection nahi ban paya.'); }
  if (res.status === 401) { store.del(KEY); show(); throw new Error('Dobara login chahiye.'); }
  return res;
}
const getJson = async (p) => (await api(p)).json();
const send = async (p, method, body) => (await api(p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();

// ---- toast, confirm dialog, bottom sheet ----
function toast(text, kind = '') {
  const t = el('div', { class: 'toast ' + kind, role: 'status' }, icon(kind === 'bad' ? 'alert' : 'check'), String(text || 'Ho gaya.'));
  $('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 5200 : 3200);
}
function overlay(cls, build) {
  const prev = document.activeElement;
  const scrim = el('div', { class: 'scrim ' + cls });
  const close = (v) => { scrim.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); if (scrim._done) scrim._done(v); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(undefined); } };
  scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(undefined); });
  document.addEventListener('keydown', onKey, true);
  scrim.append(build(close)); document.body.append(scrim);
  return { close, scrim };
}
function confirmDialog(title, text, okLabel = 'Haan, karo', danger = true) {
  return new Promise((resolve) => {
    const { scrim } = overlay('mid', (close) => {
      const cancel = btn('Raho', () => close(false), 'ghost');
      const ok = btn(okLabel, () => close(true), danger ? 'bad' : 'pri');
      setTimeout(() => cancel.focus(), 30);
      return el('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true' }, el('h3', {}, title), text ? el('p', {}, text) : el('p'), el('div', { class: 'row end' }, cancel, ok));
    });
    scrim._done = (v) => resolve(v === true);
  });
}
function openSheet(title, content) {
  return overlay('', (close) => el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, el('div', { class: 'grab' }), title ? el('h3', {}, title) : null, typeof content === 'function' ? content(close) : content));
}

// ---- safe mini-markdown for chat: **bold**, `code`, ``` fences, - lists, 1. lists, https links. Output is DOM nodes built from text, never markup. ----
function inline(text, into) {
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(https?:\/\/[^\s<>"']+)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) into.append(text.slice(last, m.index));
    if (m[1]) into.append(el('code', {}, m[1].slice(1, -1)));
    else if (m[2]) into.append(el('strong', {}, m[2].slice(2, -2)));
    else {
      let u = m[3], tail = ''; const t = u.match(/[).,;:!?]+$/); if (t) { tail = t[0]; u = u.slice(0, -tail.length); }
      into.append(el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u), tail);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) into.append(text.slice(last));
  return into;
}
function md(text) {
  const frag = document.createDocumentFragment(); const lines = String(text || '').split('\n');
  let para = [], list = null, i = 0;
  const flushP = () => { if (!para.length) return; const p = el('p'); para.forEach((ln, k) => { if (k) p.append(el('br')); inline(ln, p); }); frag.append(p); para = []; };
  const flushL = () => { if (list) { frag.append(list); list = null; } };
  while (i < lines.length) {
    const ln = lines[i];
    if (/^\s*```/.test(ln)) { flushP(); flushL(); const code = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]); frag.append(el('pre', {}, el('code', {}, code.join('\n')))); i++; continue; }
    const ul = ln.match(/^\s*[-*•]\s+(.*)$/), ol = ln.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) { flushP(); const tag = ul ? 'ul' : 'ol'; if (!list || list.tagName.toLowerCase() !== tag) { flushL(); list = el(tag); } list.append(inline((ul || ol)[1], el('li'))); i++; continue; }
    flushL();
    if (!ln.trim()) flushP(); else para.push(ln);
    i++;
  }
  flushP(); flushL();
  return frag;
}

// ---- brand orb: reacts to state (idle / listening / thinking / speaking). Static when motion is off. ----
const motionMQ = matchMedia('(prefers-reduced-motion: reduce)');
const motionOff = () => motionMQ.matches || document.documentElement.getAttribute('data-motion') === 'off';
const LOOKS = { idle: [123, 108, 255, 0.04, 1], listen: [56, 189, 248, 0.1, 2], think: [217, 70, 239, 0.08, 4], speak: [99, 179, 255, 0.14, 3] };
const orbs = new Set();
let orbState = 'idle';
function makeOrb(c) { if (c) { orbs.add({ c, x: c.getContext('2d') }); drawOrbs(performance.now()); } return c; }
function drawOrbs(t) {
  const [r, g, b, amp, cyc] = LOOKS[orbState] || LOOKS.idle;
  for (const o of orbs) {
    const { c, x } = o;
    if (!c.isConnected) { orbs.delete(o); continue; }
    if (!c.getClientRects().length) continue;
    const w = c.width, h = c.height, cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.22;
    x.clearRect(0, 0, w, h);
    const R = base * (1 + amp * Math.sin((t / 1000) * cyc * 2));
    const glow = x.createRadialGradient(cx, cy, 0, cx, cy, R * 2.4);
    glow.addColorStop(0, `rgba(${r},${g},${b},.5)`); glow.addColorStop(.5, `rgba(${r},${g},${b},.14)`); glow.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = glow; x.beginPath(); x.arc(cx, cy, R * 2.4, 0, 7); x.fill();
    const core = x.createRadialGradient(cx - R * .3, cy - R * .35, 0, cx, cy, R);
    core.addColorStop(0, '#ffffff'); core.addColorStop(.35, `rgb(${Math.min(255, r + 70)},${Math.min(255, g + 70)},255)`); core.addColorStop(1, `rgb(${r},${g},${b})`);
    x.fillStyle = core; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
    x.lineWidth = Math.max(1.5, w / 80); x.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const rr = R * (1.55 + i * .5), a0 = (t / 1000) * (i ? -1 : 1) * (.7 + i * .3) * (orbState === 'think' ? 3 : 1);
      x.strokeStyle = `rgba(${r},${g},${b},.15)`; x.beginPath(); x.arc(cx, cy, rr, 0, 7); x.stroke();
      x.strokeStyle = `rgba(${r},${g},${b},.85)`; x.beginPath(); x.arc(cx, cy, rr, a0, a0 + 1.2 + i * .4); x.stroke();
    }
  }
}
let lastOrb = 0;
function frame(t) {
  if (!document.hidden && !motionOff() && t - lastOrb > 40) { drawOrbs(t); lastOrb = t; }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const SUBS = { idle: 'Online', listen: 'Sun rahi hoon...', think: 'Soch rahi hoon...', speak: 'Bol rahi hoon...' };
const setOrb = (s) => { orbState = s || 'idle'; const sub = $('sub'); if (sub) sub.textContent = navigator.onLine === false ? 'Offline' : SUBS[orbState]; drawOrbs(performance.now()); };

// ---- Voice out: natural female neural voice from the server (/app/tts); falls back to the best female hi-IN/en-IN voice of the device ----
let actx = null, curSrc = null, speakOn = store.get('kira_speak') !== '0';
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { /* no audio */ } }
function stopSpeaking() { try { curSrc?.stop(); } catch { /* already stopped */ } curSrc = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
function pickVoice(hindi) {
  const vs = speechSynthesis.getVoices(); const lang = hindi ? 'hi' : 'en';
  const mine = vs.filter((v) => v.lang.toLowerCase().startsWith(lang));
  return mine.find((v) => /female|swara|kalpana|lekha|heera|hia|hic|neerja|priya|zira/i.test(v.name)) || mine.find((v) => !/male|ravi|hemant|madhur|prabhat|hid|hie/i.test(v.name)) || mine[0] || null;
}
function fallbackSpeak(text) {
  if (!('speechSynthesis' in window)) return setOrb('idle');
  const hindi = /[ऀ-ॿ]/.test(text); const u = new SpeechSynthesisUtterance(text);
  u.lang = hindi ? 'hi-IN' : 'en-IN'; const v = pickVoice(hindi); if (v) u.voice = v; u.pitch = 1.12; u.rate = 0.95;
  u.onstart = () => setOrb('speak'); u.onend = u.onerror = () => setOrb('idle'); speechSynthesis.speak(u);
}
async function speak(text) {
  if (!speakOn || !text) return setOrb('idle');
  stopSpeaking();
  try {
    const res = await api('/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    if (res.status === 200 && actx) {
      const j = await res.json(); const bin = atob(j.pcm); const n = bin.length >> 1; const buf = actx.createBuffer(1, n, j.rate); const ch = buf.getChannelData(0);
      for (let i = 0; i < n; i++) { const v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); ch[i] = (v > 32767 ? v - 65536 : v) / 32768; }
      const src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination); curSrc = src;
      src.onended = () => { if (curSrc === src) { curSrc = null; setOrb('idle'); } };
      setOrb('speak'); src.start(); return;
    }
  } catch { /* fall through to device voice */ }
  fallbackSpeak(text);
}

// ---- shared state ----
let recLang = store.get('kira_lang', 'hi-IN');
let lifeNote = '', lifeSub = 'Aaj';
let busy = false, pendingAsk = '', chatApi = null, current = '', navId = 0;
let chatLog = [];
try { chatLog = JSON.parse(sessionStorage.getItem('kira_chat') || '[]').filter((m) => m && (m.who === 'me' || m.who === 'ai') && typeof m.text === 'string'); } catch { chatLog = []; }
const saveChat = () => { try { sessionStorage.setItem('kira_chat', JSON.stringify(chatLog.slice(-60).map(({ who, text, ts, raw }) => ({ who, text, ts, raw })))); } catch { /* full */ } };
let fix = null; // last browser location fix {lat, lon, acc}; sent with every chat message
function getFix() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => { fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; res(fix); }, () => res(null), { timeout: 8000, maximumAge: 300000 });
  });
}
const CHIPS = [['calendar', 'Aaj ka plan kya hai?'], ['mail', 'Mail me kya aaya?'], ['sparkles', 'Tum kya kya kar sakti ho?'], ['sun', 'Aaj ka mausam'], ['trending', 'Mera portfolio'], ['wallet', 'Aaj kitna kharcha hua?']];
const COMMAND_GROUPS = [
  ['Stockky (sirf padhna)', [['Online?', '/stockky'], ['Portfolio', '/portfolio'], ['Portfolio demo', '/portfolio demo'], ['Aaj ke trades', '/today'], ['Position stocks', '/scalp'], ['Watchlist', '/watchlist'], ['Hot picks', '/picks'], ['Price alerts', '/alerts'], ['Global cues', '/global'], ['Quote...', null, '/quote RELIANCE']]],
  ['Fitness', [['Aaj ka plan', '/fit'], ['Workout', '/workout'], ['Meals', '/meals'], ['Pichhle 7 din', '/fit week'], ['Weight progress', '/fit progress'], ['Paani...', null, '/water 2'], ['Weight...', null, '/weight 73.5 96'], ['Khana...', null, '/ate 300 paneer wrap p20'], ['Kaam ho gaya...', null, '/fdone wa'], ['Nudge samay', null, '/fitnudge 19:30']]],
  ['Briefs', [['Morning', '/brief morning'], ['Market open', '/brief open'], ['Market close', '/brief close'], ['Night', '/brief night'], ['Weekly', '/brief weekly'], ['REAL in brief ON', '/brief_real on'], ['REAL in brief OFF', '/brief_real off']]],
  ['Rules / alerts', [['Meri rules', '/rules'], ['Girne par...', null, '/rule fall 3'], ['Chadhne par...', null, '/rule rise 5 TCS'], ['Upar...', null, '/rule above RELIANCE 3000'], ['Niche...', null, '/rule below INFY 1400'], ['Rule hatao...', null, '/rule_del 1']]],
  ['FRIDAY / samay', [['FRIDAY haal', '/friday'], ['Quiet hours', '/quiet'], ['Quiet set...', null, '/quiet 23:00 07:00'], ['Holidays', '/holiday'], ['Holiday jodo...', null, '/holiday add 2026-12-25 Christmas'], ['Reminders', '/reminders']]],
  ['Life organizer', [['Aaj ka plan', '/plan'], ['Tasks', '/tasks'], ['Kharcha', '/spent today'], ['Habits', '/habits'], ['Sab commands', '/life'], ['Task jodo...', null, '/task Bijli bill due:kal'], ['Kharcha jodo...', null, '/spend 250 food chai']]],
  ['System', [['Status', '/status'], ['Health', '/health'], ['AI haal', '/ai'], ['Yaadein', '/facts'], ['Audit', '/audit'], ['Automations', '/automations'], ['Devices', '/devices'], ['WhatsApp list', '/wa list'], ['Google jodo', '/connect_google'], ['Google (likhna bhi)', '/connect_google write'], ['Backup Telegram par', '/backup'], ['Help', '/help']]],
];

// ---- shared building blocks ----
const card = (ic, title, body, more, cls = '') => el('section', { class: 'card ' + cls }, title ? el('div', { class: 'card-h' }, ic ? icon(ic) : null, el('h3', {}, title), more ? el('div', { class: 'more' }, more) : null) : null, body);
const secH = (t) => el('div', { class: 'sec-h' }, el('h3', {}, t), el('span', { class: 'line' }));
const empty = (ic, title, text) => el('div', { class: 'empty' }, el('div', { class: 'ib' }, icon(ic)), el('b', {}, title), text ? el('span', { class: 'dim' }, text) : null);
const stat = (ic, label, value, sub, onclick) => el('button', { class: 'stat', type: 'button', onclick }, el('span', { class: 'l' }, icon(ic), label), el('span', { class: 'v' }, value), sub ? el('span', { class: 's' }, sub) : null);
const tile = (ic, label, onclick) => el('button', { class: 'tile', type: 'button', onclick }, el('span', { class: 'ib' }, icon(ic)), label);
const field = (label, input) => el('div', { class: 'field' }, el('label', {}, label), input);
const progress = (pct, cls = '') => { const i = el('i'); i.style.width = Math.max(0, Math.min(100, pct)) + '%'; return el('div', { class: 'progress ' + cls }, i); };
const skeleton = () => el('div', { class: 'page' }, el('div', { class: 'sk h1' }), el('div', { class: 'sk h3' }), el('div', { class: 'grid g2' }, el('div', { class: 'sk h2' }), el('div', { class: 'sk h2' })), el('div', { class: 'sk h3' }));
const errorState = (e) => card('alert', 'Kuch gadbad ho gayi', [el('p', { class: 'dim' }, String((e && e.message) || e)), btn('Phir koshish karo', () => openTab(current), 'sm', 'refresh')]);
const copyText = async (t, msg = 'Copy ho gaya') => { try { await navigator.clipboard.writeText(t); toast(msg); } catch { toast('Copy nahi ho paya', 'bad'); } };
function downloadBlob(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); }

// pending approvals badge (sidebar, bottom bar)
let pendingCount = 0;
function setBadge(n) {
  pendingCount = n;
  for (const b of document.querySelectorAll('[data-badge="approvals"]')) { b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; }
}
async function refreshBadge() { if (!token()) return; try { const r = await getJson('/approvals'); setBadge((r.pending || []).length); } catch { /* offline */ } }

function approvalBox(p, onDone) {
  const note = el('div', { class: 'note', role: 'status' });
  const ok = el('button', { class: 'btn pri sm', type: 'button' }, icon('check'), 'Approve');
  const no = el('button', { class: 'btn bad sm', type: 'button' }, icon('x'), 'Reject');
  const act = (verb) => async () => {
    ok.disabled = no.disabled = true;
    try { const r = await send(`/approvals/${p.id}/${verb}`, 'POST', {}); note.textContent = r.say || 'Ho gaya.'; }
    catch (e) { note.textContent = String(e.message || e); ok.disabled = no.disabled = false; return; }
    refreshBadge(); if (onDone) onDone();
  };
  ok.addEventListener('click', act('approve')); no.addEventListener('click', act('reject'));
  return el('div', { class: 'ap' }, el('div', { class: 'ph' }, icon('shield'), 'Aapki ijazat chahiye'), el('div', { class: 'pv' }, p.preview), el('div', { class: 'row' }, ok, no), note);
}

// ask KIRA from anywhere (home box, palette, quick actions)
function goAsk(text) { if (current === 'Chat' && chatApi) chatApi.ask(text); else { pendingAsk = text; openTab('Chat'); } }

const TABS = {
  Home: async (v) => {
    const [st, lf, ap, fd, ft] = (await Promise.allSettled([getJson('/state'), getJson('/life'), getJson('/approvals'), getJson('/feed'), getJson('/fitness/today')])).map((r) => (r.status === 'fulfilled' ? r.value : null));
    const life = lf && !lf.error ? lf : null;
    const pend = (ap && ap.pending) || []; setBadge(pend.length);
    const h = new Date().getHours();
    const hello = h < 5 ? 'Shubh ratri' : h < 12 ? 'Suprabhat' : h < 17 ? 'Namaste' : h < 21 ? 'Shubh sandhya' : 'Shubh ratri';
    const ask = el('input', { placeholder: 'KIRA se kuch bhi poochho...', autocomplete: 'off', enterkeyhint: 'send', 'aria-label': 'KIRA se poochho' });
    const go = () => { if (ask.value.trim()) goAsk(ask.value.trim()); };
    ask.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const stopped = st && st.stopped;
    v.append(el('section', { class: 'card hl' },
      el('div', { class: 'faint' }, new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })),
      el('h2', { class: 'hero-t' }, hello + ', ', el('span', { class: 'grad' }, 'Boss')),
      el('div', { class: 'row' }, el('span', { class: 'pill ' + (st ? (stopped ? 'bad' : 'ok') : '') }, el('i', { class: 'dot' }), st ? (stopped ? 'STOP mode ON' : 'KIRA chal rahi hai') : 'Status nahi mila'),
        st && st.google ? el('span', { class: 'pill' }, icon('globe'), 'Google: ' + st.google) : null),
      el('div', { class: 'row' }, el('div', { class: 'grow' }, ask), ibtn('send', 'Bhejo', go, 'pri'))));
    const open = life ? life.tasks.length : '—';
    const doneH = life ? life.habits.filter((x) => x.doneToday).length : 0;
    v.append(el('div', { class: 'grid g4' },
      stat('tasks', 'Open tasks', String(open), life ? (life.tasks.some((t) => t.prio === 1) ? 'Zaroori kaam hain' : 'Sab control mein') : 'Phone unlock chahiye', () => { lifeSub = 'Aaj'; openTab('Life'); }),
      stat('wallet', 'Aaj ka kharcha', life ? rs(life.spend.today) : '—', life ? 'Is mahine ' + rs(life.spend.month) : '', () => { lifeSub = 'Paise'; openTab('Life'); }),
      stat('flame', 'Habits aaj', life ? `${doneH}/${life.habits.length}` : '—', life && life.habits.length ? (doneH === life.habits.length ? 'Sab ho gaye' : (life.habits.length - doneH) + ' baaki') : 'Koi habit nahi', () => { lifeSub = 'Aaj'; openTab('Life'); }),
      stat('shield', 'Approvals', String(pend.length), pend.length ? 'Aapka intezaar hai' : 'Sab clear', () => openTab('Approvals'))));

    v.append(secH('Jaldi karo'));
    v.append(el('div', { class: 'grid g4' },
      tile('calendar', 'Aaj ka plan', () => goAsk('/plan')), tile('mail', 'Mail dekho', () => openTab('Mail')),
      tile('sparkles', 'Morning brief', () => goAsk('/brief morning')), tile('sun', 'Aaj ka mausam', () => goAsk('Aaj ka mausam kaisa hai?')),
      tile('plus', 'Task jodo', () => { lifeSub = 'Aaj'; openTab('Life'); }), tile('wallet', 'Kharcha jodo', () => { lifeSub = 'Paise'; openTab('Life'); }),
      tile('trending', 'Portfolio', () => openTab('Portfolio')), tile('command', 'Sab commands', () => openTab('Commands'))));

    const left = el('div'), right = el('div');
    if (pend.length) left.append(card('shield', 'Approval chahiye', pend.slice(0, 3).map((p) => approvalBox(p, () => setTimeout(() => openTab('Home', true), 900))), pend.length > 3 ? btn('Sab dekho (' + pend.length + ')', () => openTab('Approvals'), 'sm ghost') : null, 'hl'));
    if (life) {
      const tasks = life.tasks.slice(0, 6);
      left.append(card('tasks', 'Aaj ke kaam', tasks.length ? el('div', { class: 'list' }, tasks.map((t) => {
        const cb = el('input', { type: 'checkbox', 'aria-label': 'Ho gaya: ' + t.title });
        cb.addEventListener('change', async () => { const r = await send('/life/task/' + t.id + '/done', 'POST', {}).catch(() => ({ error: 'Nahi hua' })); if (r.error) { toast(r.error, 'bad'); cb.checked = false; } else { toast(r.say || 'Shabash Boss!'); openTab('Home', true); } });
        return el('div', { class: 'li' }, cb, el('div', { class: 'body' }, el('div', { class: 'ttl' }, t.title), (t.due_day || t.tag) ? el('div', { class: 'meta' }, [t.due_day, t.tag ? '#' + t.tag : ''].filter(Boolean).join('  ·  ')) : null), t.prio === 1 ? el('span', { class: 'badge bad' }, 'Zaroori') : null);
      })) : empty('check', 'Koi open task nahi', 'Maze karo, ya naya task jodo.'), btn('Sab tasks', () => { lifeSub = 'Aaj'; openTab('Life'); }, 'sm ghost', 'right')));
      if (life.insights.length) left.append(card('sparkles', 'Smart salah', life.insights.slice(0, 3).map((t) => el('p', { class: 'dim pre' }, t))));
      if (life.habits.length) left.append(card('flame', 'Habits', el('div', { class: 'list' }, life.habits.slice(0, 5).map((x) => el('div', { class: 'li' }, el('span', { class: 'badge ' + (x.doneToday ? 'ok' : '') }, x.doneToday ? 'Ho gaya' : 'Baaki'), el('div', { class: 'body' }, el('div', { class: 'ttl' }, x.name), el('div', { class: 'meta' }, `Streak ${x.streak} din  ·  hafte mein ${x.week}/7`)))))));
    } else left.append(card('lock', 'Life organizer', empty('lock', 'Abhi band hai', 'Phone unlock hone par tasks, habits aur kharcha yahan dikhenge.')));
    if (ft && !ft.error) {
      const fv = ft.linked && ft.view && ft.view.hasPlan ? ft.view : null;
      const fd1 = fv ? fv.tasks.filter((t) => t.d).length : 0;
      right.append(card('flame', 'Fitness aaj', fv ? [
        el('p', { class: 'dim' }, `Kaam ${fd1}/${fv.tasks.length} · Paani ${fv.water}/${fv.waterGoal} · ${fv.eat}/${fv.goalKcal} kcal`),
        progress(fv.tasks.length ? (fd1 / fv.tasks.length) * 100 : 0),
        el('div', { class: 'row' }, btn('+1 glass', async () => { const r = await send('/fitness/log', 'POST', { kind: 'water', glasses: 1 }).catch(() => ({ error: 'Nahi hua' })); if (r.error) toast(r.error, 'bad'); else { toast(r.text); openTab('Home', true); } }, 'sm', 'plus'), btn('Fitness kholo', () => openTab('Fitness'), 'sm ghost', 'right'))]
        : [el('p', { class: 'dim' }, 'Fitness app ek baar kholo, phir yahan aaj ka haal dikhega.'), btn('Fitness kholo', () => openTab('Fitness'), 'sm ghost', 'right')]));
    }
    const rem = (st && st.reminders) || [];
    right.append(card('bell', 'Aane wale reminders', rem.length ? el('div', { class: 'list' }, rem.slice(0, 5).map((r) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'ttl' }, r.text), el('div', { class: 'meta' }, r.due))))) : empty('bell', 'Koi reminder pending nahi')));
    const feed = (fd && fd.items) || [];
    right.append(card('inbox', 'Haal ki activity', feed.length ? el('div', { class: 'list' }, feed.slice(0, 4).map((i) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'meta' }, `${when(i.ts)}  ·  ${i.kind}`), el('div', { class: 'ttl pre' }, String(i.text).slice(0, 160)))))) : empty('inbox', 'Abhi kuch nahi aaya'), feed.length ? btn('Poori feed', () => openTab('Feed'), 'sm ghost', 'right') : null));
    if (life && life.birthdays.length) right.append(card('gift', 'Janamdin', el('div', { class: 'list' }, life.birthdays.slice(0, 3).map((b) => el('div', { class: 'li' }, el('div', { class: 'avatar' }, initial(b.name)), el('div', { class: 'body' }, el('div', { class: 'ttl' }, b.name), el('div', { class: 'meta' }, (b.days === 0 ? 'AAJ' : b.days + ' din baad') + (b.turns ? ` · ${b.turns} saal` : ''))))))));
    v.append(el('div', { class: 'cols' }, left, right));
  },

  Chat: async (v) => {
    const log = el('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
    const jump = ibtn('arrowdown', 'Neeche jao', () => toEnd(), 'round sm jump'); jump.hidden = true;
    const box = el('textarea', { rows: '1', placeholder: 'KIRA se kuch bhi poochho...', autocomplete: 'off', enterkeyhint: 'send', autocapitalize: 'sentences', lang: 'hi', 'aria-label': 'Message likho' });
    const pop = el('div', { class: 'cmdpop', hidden: true });
    const toEnd = () => requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; jump.hidden = true; });
    log.addEventListener('scroll', () => { jump.hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 160; });
    const autosize = () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 150) + 'px'; };
    const row = (m, last) => {
      const body = el('div', { class: 'b ' + m.who + (m.raw ? ' raw' : '') });
      if (m.raw) body.textContent = m.text; else body.append(md(m.text));
      for (const p of m.pending || []) body.append(approvalBox(p));
      const lastMe = [...chatLog].reverse().find((x) => x.who === 'me');
      return el('div', { class: 'msgrow ' + m.who }, el('div', { class: 'av' }, m.who === 'me' ? 'B' : 'K'),
        el('div', { class: 'bwrap' }, body, el('div', { class: 'mfoot' }, hhmm(m.ts || Date.now()),
          el('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Copy', title: 'Copy', onclick: () => copyText(m.text) }, icon('copy')),
          m.who === 'ai' && last && lastMe ? el('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Dobara jawab do', title: 'Dobara jawab do', onclick: () => ask(lastMe.text, true) }, icon('refresh')) : null)));
    };
    const paint = () => {
      log.replaceChildren();
      if (!chatLog.length) {
        log.append(el('div', { class: 'welcome' }, makeOrb(el('canvas', { width: '280', height: '280', 'aria-hidden': 'true' })), el('h2', { class: 'hero-t' }, 'Boliye, ', el('span', { class: 'grad' }, 'Boss')),
          el('p', { class: 'dim' }, 'Likho, mic dabao ya Hindi/English mein kuch bhi poochho. "/" se commands milte hain.'),
          el('div', { class: 'chips' }, CHIPS.map(([ic, c]) => el('button', { class: 'chip', type: 'button', onclick: () => ask(c) }, icon(ic), c)))));
      } else chatLog.forEach((m, i) => log.append(row(m, i === chatLog.length - 1)));
      toEnd(); saveChat();
    };
    const ask = async (text, retry = false) => {
      text = String(text || '').trim();
      if (!text || busy) return;
      unlockAudio(); stopSpeaking();
      busy = true; box.value = ''; autosize(); pop.hidden = true; sendBtn.disabled = true;
      if (retry) { if (chatLog.length && chatLog[chatLog.length - 1].who === 'ai') chatLog.pop(); } else chatLog.push({ who: 'me', text, ts: Date.now() });
      paint();
      log.append(el('div', { class: 'msgrow ai' }, el('div', { class: 'av' }, 'K'), el('div', { class: 'bwrap' }, el('div', { class: 'b ai' }, el('span', { class: 'dots', 'aria-label': 'KIRA soch rahi hai' }, el('span'), el('span'), el('span'))))));
      toEnd(); setOrb('think');
      let reply = '';
      try {
        if (text.startsWith('/')) { const r = await send('/cmd', 'POST', { text }); chatLog.push({ who: 'ai', text: r.text || r.error || '...', pending: r.pending || [], ts: Date.now(), raw: true }); }
        else { const r = await send('/chat', 'POST', { text, ...(fix || {}) }); reply = r.spoken || r.say || ''; chatLog.push({ who: 'ai', text: r.say || r.error || '...', pending: r.pending || [], ts: Date.now() }); }
      } catch (e) { chatLog.push({ who: 'ai', text: 'Connection mein dikkat: ' + String(e.message || e), ts: Date.now() }); }
      busy = false; sendBtn.disabled = false;
      if (current === 'Chat') paint(); else saveChat();
      if (reply) speak(reply); else setOrb('idle');
    };
    const sendBtn = ibtn('send', 'Bhejo', () => ask(box.value), 'pri round');
    // "/" shows the command list
    const SLASH = COMMAND_GROUPS.flatMap(([, items]) => items.map(([label, cmd, tpl]) => [cmd || tpl, label]));
    const matches = () => { const q = box.value; if (!q.startsWith('/') || /\s/.test(q.slice(1)) && !SLASH.some(([c]) => c === q)) return []; return SLASH.filter(([c]) => c.startsWith(q) && c !== q).slice(0, 8); };
    const showPop = () => {
      const ms = matches(); pop.replaceChildren(); pop.hidden = !ms.length;
      for (const [c, label] of ms) pop.append(el('button', { type: 'button', onclick: () => { box.value = c + (c.includes(' ') ? '' : ' '); pop.hidden = true; box.focus(); autosize(); } }, el('b', {}, c), el('span', {}, label)));
    };
    box.addEventListener('input', () => { autosize(); showPop(); });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(box.value); }
      else if (e.key === 'Tab' && !pop.hidden) { e.preventDefault(); pop.firstChild.click(); }
      else if (e.key === 'Escape') pop.hidden = true;
    });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    const mic = ibtn('mic', 'Bolo', () => {
      if (rec) { rec.stop(); return; }
      unlockAudio(); stopSpeaking();
      rec = new SR(); rec.lang = recLang; rec.interimResults = false; rec.maxAlternatives = 1;
      mic.classList.add('rec'); setOrb('listen');
      rec.onresult = (e) => ask(e.results[0][0].transcript);
      rec.onend = () => { rec = null; mic.classList.remove('rec'); if (!busy) setOrb('idle'); };
      rec.onerror = (e) => { if (e.error && e.error !== 'no-speech' && e.error !== 'aborted') toast('Mic nahi chala. Permission ya internet dekho.', 'bad'); };
      rec.start();
    }, 'round'); if (!SR) mic.hidden = true;
    // tools row
    const spk = ibtn(speakOn ? 'volume' : 'mute', 'Jawab bolkar sunao', () => { unlockAudio(); speakOn = !speakOn; store.set('kira_speak', speakOn ? '1' : '0'); spk.replaceChildren(icon(speakOn ? 'volume' : 'mute')); if (!speakOn) { stopSpeaking(); setOrb('idle'); } toast(speakOn ? 'Voice jawab ON' : 'Voice jawab OFF'); }, 'ghost sm');
    const lang = el('button', { class: 'btn ghost sm', type: 'button', title: 'Bolne ki bhasha', 'aria-label': 'Bolne ki bhasha' }, recLang === 'hi-IN' ? 'हिं' : 'EN');
    lang.addEventListener('click', () => { recLang = recLang === 'hi-IN' ? 'en-IN' : 'hi-IN'; store.set('kira_lang', recLang); lang.textContent = recLang === 'hi-IN' ? 'हिं' : 'EN'; toast(recLang === 'hi-IN' ? 'Bolne ki bhasha: Hindi' : 'Bolne ki bhasha: English'); });
    if (!SR) lang.hidden = true;
    const loc = ibtn('pin', 'Meri location KIRA ko do', async () => {
      const f = await getFix();
      if (!f) { toast('Location nahi mili. Browser mein Location ki permission Allow karo.', 'bad'); return; }
      const r = await send('/location', 'POST', f).catch(() => ({}));
      toast(r.ok ? 'Location mil gayi: ' + (r.place || 'naam nahi mila') : 'Location save nahi hui', r.ok ? '' : 'bad');
    }, 'ghost sm');
    const exp = ibtn('download', 'Chat download karo', () => { if (!chatLog.length) return toast('Abhi chat khaali hai', 'bad'); downloadBlob(new Blob([chatLog.map((m) => `[${when(m.ts || Date.now())}] ${m.who === 'me' ? 'BOSS' : 'KIRA'}: ${m.text}`).join('\n\n')], { type: 'text/plain' }), 'kira-chat.txt'); }, 'ghost sm');
    const fresh = btn('Naya chat', async () => { if (!chatLog.length || await confirmDialog('Naya chat?', 'Is screen ki purani baatcheet saaf ho jayegi. KIRA ki yaadein nahi mitengi.', 'Saaf karo')) { chatLog = []; paint(); } }, 'ghost sm', 'plus');
    navigator.permissions?.query({ name: 'geolocation' }).then((s) => { if (s.state === 'granted') getFix(); }).catch(() => undefined);
    v.append(el('div', { class: 'chatwrap' },
      el('div', { class: 'row chatbar' }, fresh, el('span', { class: 'grow' }), lang, spk, loc, exp),
      el('div', { class: 'logbox' }, log, jump),
      el('div', { class: 'composerwrap' }, pop, el('div', { class: 'composer' }, box, mic, sendBtn))));
    chatApi = { ask, focus: () => box.focus() };
    paint();
    if (innerWidth >= 960) box.focus();
    if (pendingAsk) { const t = pendingAsk; pendingAsk = ''; setTimeout(() => ask(t), 60); }
  },

  Commands: async (v) => {
    const out = el('div', { class: 'card', hidden: true });
    const recent = () => { try { return JSON.parse(store.get('kira_recent', '[]')); } catch { return []; } };
    const recentBox = el('div', { class: 'chips' });
    const paintRecent = () => { recentBox.replaceChildren(...recent().map((c) => el('button', { class: 'chip', type: 'button', onclick: () => run(c) }, icon('history'), c))); recentBox.hidden = !recent().length; };
    const run = async (text) => {
      out.hidden = false; out.replaceChildren(el('div', { class: 'sk h3' }));
      const list = [text, ...recent().filter((x) => x !== text)].slice(0, 6); store.set('kira_recent', JSON.stringify(list)); paintRecent();
      try {
        const r = await send('/cmd', 'POST', { text }); const body = r.text || r.error || 'Ho gaya.';
        out.replaceChildren(el('div', { class: 'card-h' }, icon('terminal'), el('h3', { class: 'mono' }, text), el('div', { class: 'more' }, ibtn('copy', 'Copy', () => copyText(body), 'ghost sm'))), el('div', { class: 'pre' }, body));
        for (const p of r.pending || []) out.append(approvalBox(p));
      } catch (e) { out.replaceChildren(el('p', { class: 'err' }, String(e.message || e))); }
      out.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const box = el('input', { placeholder: '/rule fall 3   ya   /quote TCS', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Command likho' });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && box.value.trim()) run(box.value.trim()); });
    const search = el('input', { type: 'search', placeholder: 'Command dhoondho...', autocomplete: 'off', 'aria-label': 'Command dhoondho' });
    const groups = el('div');
    const fill = (t) => () => { box.value = t; box.focus(); box.setSelectionRange(t.length, t.length); };
    const paint = () => {
      const q = search.value.trim().toLowerCase(); groups.replaceChildren();
      for (const [title, items] of COMMAND_GROUPS) {
        const hit = items.filter(([label, cmd, tpl]) => !q || (label + ' ' + (cmd || tpl)).toLowerCase().includes(q));
        if (!hit.length) continue;
        groups.append(secH(title), el('div', { class: 'chips' }, hit.map(([label, cmd, tpl]) => el('button', { class: 'chip', type: 'button', title: cmd || tpl, onclick: cmd ? () => run(cmd) : fill(tpl) }, label))));
      }
      if (!groups.children.length) groups.append(empty('search', 'Kuch nahi mila', 'Doosra shabd try karo.'));
    };
    search.addEventListener('input', paint);
    v.append(card('terminal', 'Command chalao', [el('div', { class: 'row' }, el('div', { class: 'grow' }, box), ibtn('send', 'Chalao', () => box.value.trim() && run(box.value.trim()), 'pri')), recentBox, el('p', { class: 'faint' }, 'Jin chips par "..." hai wo input mein ek namuna bhar dete hain: usse badalke chalao.')]), out, search, groups);
    paintRecent(); paint();
  },

  AI: async (v) => {
    const BADGE = { ok: ['ok', 'Chal raha hai'], cooldown: ['warn', 'Aaram (5 min)'], off: ['', 'Band'], 'no-key': ['bad', 'Key/setup nahi'], capped: ['warn', 'Aaj ka limit poora'] };
    const { items } = await getJson('/ai');
    const names = items.map((i) => i.name);
    const save = async (body) => { await send('/ai', 'POST', body); openTab('AI', true); };
    v.append(card('cpu', 'Fallback chain', el('p', { class: 'dim' }, 'KIRA upar se neeche in AI ko try karti hai. Koi AI limit, error ya down ho to wahi poora kaam (baatcheet + tools ka data) agle AI ko turant de diya jata hai. Order badalne ke liye ▲▼ dabao.'), null, 'hl'));
    items.forEach((a, idx) => {
      const [bc, bt] = BADGE[a.status] || ['', a.status];
      const pct = a.cap ? Math.round((a.used / a.cap) * 100) : 0;
      const result = el('div', { class: 'note' });
      const test = el('button', { class: 'btn sm', type: 'button' }, icon('zap'), 'Test');
      test.addEventListener('click', async () => { test.disabled = true; result.textContent = 'Test chal raha hai...'; try { const r = await send('/ai/test', 'POST', { name: a.name }); result.className = 'note' + (r.ok ? '' : ' err'); result.textContent = r.text; } catch (e) { result.className = 'note err'; result.textContent = String(e.message || e); } test.disabled = false; });
      v.append(el('section', { class: 'card' },
        el('div', { class: 'card-h' }, el('span', { class: 'avatar' }, '#' + a.position), el('div', { class: 'grow' }, el('h3', {}, a.label), el('div', { class: 'faint' }, a.model)), el('span', { class: 'badge ' + bc }, el('i', { class: 'dot' }), bt)),
        el('div', {}, el('div', { class: 'row' }, el('span', { class: 'dim' }, 'Aaj ke calls'), el('span', { class: 'grow' }), el('b', { class: 'dim' }, `${a.used}/${a.cap}`)), progress(pct, pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : '')),
        el('div', { class: 'faint' }, 'Aakhri safal: ' + ago(a.lastOk)),
        a.lastErr ? el('div', { class: 'faint err' }, `Aakhri error (${ago(a.lastErrAt)}): ${a.lastErr}`) : null,
        el('div', { class: 'row' },
          el('button', { class: 'btn sm ' + (a.enabled ? 'bad' : 'ok'), type: 'button', onclick: () => save({ name: a.name, on: !a.enabled }) }, icon('power'), a.enabled ? 'Band karo' : 'Chalu karo'),
          idx > 0 ? ibtn('up', 'Upar le jao', () => { const o = [...names]; [o[idx - 1], o[idx]] = [o[idx], o[idx - 1]]; save({ order: o }); }, 'sm') : null,
          idx < items.length - 1 ? ibtn('down', 'Neeche le jao', () => { const o = [...names]; [o[idx + 1], o[idx]] = [o[idx], o[idx + 1]]; save({ order: o }); }, 'sm') : null, test), result));
    });
    v.append(el('p', { class: 'faint' }, 'Gemini aur Groq ki key Cloudflare secrets mein hoti hai (GEMINI_API_KEY, GROQ_API_KEY). Cloudflare Workers AI ko key nahi chahiye, wo free quota se chalta hai.'));
  },

  Status: async (v) => {
    const s = await getJson('/state');
    v.append(el('section', { class: 'card ' + (s.stopped ? '' : 'hl') },
      el('div', { class: 'card-h' }, icon('power'), el('h3', {}, s.stopped ? 'KIRA ruki hui hai' : 'KIRA chal rahi hai'), el('div', { class: 'more' }, el('span', { class: 'pill ' + (s.stopped ? 'bad' : 'ok') }, el('i', { class: 'dot' }), s.stopped ? 'STOP ON' : 'LIVE'))),
      el('p', { class: 'dim' }, s.stopped ? 'STOP mode mein KIRA koi kaam ya alert nahi bhejegi. Chalu karne ke liye neeche dabao.' : 'Alerts, reminders aur briefs chal rahe hain. Emergency mein ek tap se sab rok sakte ho.'),
      el('button', { class: 'btn ' + (s.stopped ? 'pri' : 'bad'), type: 'button', onclick: async () => { if (!s.stopped && !(await confirmDialog('KIRA ko rokna hai?', 'Sab alerts aur kaam band ho jayenge jab tak aap wapas chalu na karo.', 'Haan, roko'))) return; await send('/stop', 'POST', { on: !s.stopped }); toast(s.stopped ? 'KIRA wapas chalu' : 'KIRA ruk gayi'); openTab('Status', true); } }, icon('power'), s.stopped ? 'KIRA chalu karo' : 'KIRA rok do')));
    const info = (ic, k, val) => el('div', { class: 'stat info' }, el('span', { class: 'l' }, icon(ic), k), el('span', { class: 'v' }, String(val)));
    const grid = el('div', { class: 'grid g2' }, info('clock', 'Samay', s.time), info('bell', 'Quiet hours', s.quiet), info('globe', 'Google', s.google), info('cpu', 'AI aaj', `Gemini ${s.ai.gemini} · Groq ${s.ai.groq}`), info('video', 'YouTube quota', s.yt_units + ' units'));
    v.append(grid);
    const h = await getJson('/health');
    v.append(card('activity', 'Health check', [el('div', { class: 'list' }, h.lines.map((x) => el('div', { class: 'li' }, icon('check'), el('div', { class: 'body pre' }, x)))), h.problems.length ? el('div', { class: 'stack' }, h.problems.map((x) => el('div', { class: 'badge warn pre' }, icon('alert'), x))) : el('span', { class: 'badge ok' }, icon('check'), 'Sab theek lag raha hai')]));
    v.append(card('bell', 'Pending reminders', s.reminders.length ? el('div', { class: 'list' }, s.reminders.map((r) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'ttl' }, r.text), el('div', { class: 'meta' }, r.due))))) : empty('bell', 'Koi pending reminder nahi')));
  },

  Approvals: async (v) => {
    const { pending } = await getJson('/approvals'); setBadge(pending.length);
    v.append(el('p', { class: 'dim' }, 'KIRA koi bhi risky kaam (mail bhejna, delete karna, likhna) aapki ijazat ke bina nahi karti. Yahan har request aapke haath mein hai.'));
    if (!pending.length) return v.append(card('', '', empty('shield', 'Sab clear, Boss', 'Koi approval pending nahi hai.')));
    for (const p of pending) v.append(card('shield', 'Request #' + p.id, approvalBox(p, () => setTimeout(() => openTab('Approvals', true), 1000))));
  },

  Feed: async (v) => {
    const { items } = await getJson('/feed');
    if (!items.length) return v.append(card('', '', empty('inbox', 'Abhi kuch nahi aaya', 'Naye alerts aur mail yahan dikhenge.')));
    const kinds = ['Sab', ...new Set(items.map((i) => i.kind))]; let cur = 'Sab';
    const list = el('div', { class: 'stack' });
    const chips = el('div', { class: 'chips' });
    const paint = () => {
      chips.replaceChildren(...kinds.map((k) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === cur), onclick: () => { cur = k; paint(); } }, (k === cur ? '● ' : '') + k)));
      list.replaceChildren(...items.filter((i) => cur === 'Sab' || i.kind === cur).map((i) => el('section', { class: 'card' }, el('div', { class: 'row' }, el('span', { class: 'badge acc' }, i.kind), el('span', { class: 'faint', title: when(i.ts) }, ago(i.ts))), el('div', { class: 'pre' }, i.text))));
    };
    v.append(chips, list); paint();
  },

  Mail: async (v) => {
    const r = await getJson('/mail');
    if (r.error) return v.append(card('mail', 'Mail', empty('alert', 'Mail nahi khul payi', r.error)));
    if (!r.items.length) v.append(card('', '', empty('mail', 'Inbox saaf hai', 'Koi unread mail nahi.')));
    else v.append(card('mail', r.items.length + ' unread', el('div', { class: 'list' }, r.items.map((m) => {
      const name = String(m.from).replace(/<.*$/, '').replace(/["']/g, '').trim() || m.from;
      return el('div', { class: 'li' }, el('div', { class: 'avatar' }, initial(name)), el('div', { class: 'body' }, el('div', { class: 'ttl' }, m.subject || '(bina subject)'), el('div', { class: 'meta' }, m.from)));
    }))));
    if (r.hidden) v.append(el('div', { class: 'badge warn' }, icon('lock'), `${r.hidden} sensitive mail chhupayi gayi`));
  },

  Portfolio: async (v) => {
    const out = el('div', { class: 'pre mono' });
    const body = el('div', { hidden: true }, out);
    const show = el('button', { class: 'btn pri', type: 'button' }, icon('trending'), 'Portfolio dikhao');
    show.addEventListener('click', async () => {
      if (!body.hidden) { body.hidden = true; out.textContent = ''; show.replaceChildren(icon('trending'), 'Portfolio dikhao'); return; }
      show.disabled = true; out.textContent = 'Aa raha hai...'; body.hidden = false;
      try { out.textContent = (await getJson('/portfolio')).text; show.replaceChildren(icon('lock'), 'Chhupao'); } catch (e) { out.textContent = String(e.message || e); }
      show.disabled = false;
    });
    v.append(card('lock', 'Privacy pehle', el('p', { class: 'dim' }, 'REAL portfolio fixed template se aata hai, AI ke bina. Screen par tabhi dikhta hai jab aap button dabate ho.'), null, 'hl'), card('trending', 'Aapka portfolio', [show, body]));
  },

  Memory: async (v) => {
    const ta = el('textarea', { rows: '2', placeholder: 'Kuch yaad rakhwana hai... (jaise: meri gaadi ka number UP32...)', 'aria-label': 'Nayi yaad' });
    v.append(card('database', 'Nayi yaad', [ta, el('div', { class: 'row end' }, btn('Save karo', async () => { if (!ta.value.trim()) return toast('Pehle kuch likho', 'bad'); await send('/facts', 'POST', { text: ta.value }); toast('Yaad save ho gayi'); openTab('Memory', true); }, 'pri', 'check'))]));
    const { items } = await getJson('/facts');
    const q = el('input', { type: 'search', placeholder: `${items.length} yaadon mein dhoondho...`, 'aria-label': 'Yaadein dhoondho' });
    const list = el('div', { class: 'stack' });
    const paint = () => {
      const s = q.value.trim().toLowerCase(); list.replaceChildren();
      const hit = items.filter((f) => !s || (f.text + ' ' + f.category).toLowerCase().includes(s));
      for (const f of hit) list.append(el('section', { class: 'card' }, el('div', { class: 'row' }, el('span', { class: 'badge acc' }, f.category), el('span', { class: 'faint' }, '#' + f.id), el('span', { class: 'grow' }), ibtn('trash', 'Mita do', async () => { if (await confirmDialog('Ye yaad mita doon?', f.text.slice(0, 120))) { await api('/facts/' + f.id, { method: 'DELETE' }); toast('Yaad mita di'); openTab('Memory', true); } }, 'ghost sm')), el('div', { class: 'pre' }, f.text)));
      if (!hit.length) list.append(empty('database', items.length ? 'Kuch nahi mila' : 'Abhi koi yaad nahi', items.length ? '' : 'KIRA ko kuch batao, wo yaad rakhegi.'));
    };
    q.addEventListener('input', paint);
    if (items.length) v.append(q); v.append(list); paint();
  },

  Life: async (v) => {
    const d = await getJson('/life');
    if (d.error) return v.append(card('lock', 'Life organizer', empty('lock', 'Abhi band hai', d.error)));
    if (lifeNote) { toast(lifeNote); lifeNote = ''; }
    // Every write goes through the server, which decides what is allowed. Server text is only ever shown with textContent.
    const post = async (path, body, reload = true) => {
      let r;
      try { r = await send(path, 'POST', body); } catch (e) { toast(String(e.message || e), 'bad'); return null; }
      if (r.error) { toast(r.error, 'bad'); return null; }
      if (reload) { lifeNote = r.say || 'Ho gaya.'; openTab('Life', true); }
      return r;
    };
    const opt = (value, label) => el('option', { value }, label);
    const delItem = (title, meta, path, askTitle) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'ttl' }, title), meta ? el('div', { class: 'meta' }, meta) : null),
      ibtn('trash', 'Hatao', async () => { if (await confirmDialog(askTitle, title.slice(0, 120))) post(path, {}); }, 'ghost sm'));
    const hbars = (rows, label) => { const max = Math.max(1, ...rows.map((r) => r.amount)); return el('div', { class: 'bars' }, rows.map((r) => el('div', { class: 'bar' }, el('div', { class: 'top' }, el('span', {}, label(r)), el('span', {}, rs(r.amount))), progress((r.amount / max) * 100)))); };
    const colChart = (rows, label) => {
      const max = Math.max(1, ...rows.map((r) => r.amount));
      return el('div', { class: 'cols-chart', role: 'img', 'aria-label': 'Kharche ka chart' }, rows.map((r, i) => { const bar = el('i', { title: rs(r.amount) }); bar.style.height = Math.max(3, Math.round((r.amount / max) * 92)) + 'px'; return el('div', { class: 'c' + (i === rows.length - 1 ? ' cur' : '') }, bar, el('span', {}, label(r))); }));
    };
    const monthLabel = (m) => /^\d{4}-\d{2}$/.test(m) ? new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' }) : m;
    const panels = { Aaj: el('div', { class: 'stack' }), Paise: el('div', { class: 'stack' }), Notes: el('div', { class: 'stack' }), Yaad: el('div', { class: 'stack' }) };
    const SUBLABEL = { Aaj: 'Aaj', Paise: 'Paise', Notes: 'Notes', Yaad: 'Yaad' };
    if (!panels[lifeSub]) lifeSub = 'Aaj';
    const seg = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Life sections' });
    const setSub = (k) => { lifeSub = k; for (const [n, p] of Object.entries(panels)) p.hidden = n !== k; for (const b of seg.children) { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-selected', String(b.dataset.k === k)); } };
    for (const k of Object.keys(panels)) seg.append(el('button', { type: 'button', role: 'tab', 'data-k': k, onclick: () => setSub(k) }, SUBLABEL[k]));
    const A = panels.Aaj, P = panels.Paise, N = panels.Notes, Y = panels.Yaad;

    // ======================= AAJ =======================
    const say = el('input', { placeholder: 'Bolo ya likho: kharcha 200 chai', autocomplete: 'off', enterkeyhint: 'send', lang: 'hi', 'aria-label': 'Jaldi entry' });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const doSay = () => { if (say.value.trim()) post('/life/say', { text: say.value }); };
    const mic = ibtn('mic', 'Bolo', () => {
      const r = new SR(); r.lang = recLang; r.interimResults = false; r.maxAlternatives = 1;
      mic.classList.add('rec');
      r.onresult = (e) => { say.value = e.results[0][0].transcript; doSay(); };
      r.onend = () => mic.classList.remove('rec');
      r.onerror = () => toast('Mic nahi chala (permission ya network).', 'bad');
      r.start();
    }, 'round'); if (!SR) mic.hidden = true;
    say.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSay(); });
    const EX = ['kharcha 200 chai', 'task report bhejna kal', 'habit water ho gaya', 'idea video series #tube', 'pomodoro 25'];
    A.append(card('zap', 'Bolke ya likhke jaldi entry', [el('div', { class: 'row' }, el('div', { class: 'grow' }, say), mic, ibtn('send', 'Bhejo', doSay, 'pri round')),
      el('div', { class: 'chips' }, EX.map((x) => el('button', { class: 'chip', type: 'button', onclick: () => { say.value = x; say.focus(); } }, x)))], null, 'hl'));
    for (const t of d.insights) A.append(card('sparkles', 'Smart salah', el('div', { class: 'pre dim' }, t)));

    // Pomodoro
    const pm = card('timer', 'Pomodoro', el('div', { class: 'pre' }, d.pomo.text));
    if (d.pomo.active) pm.append(btn('Roko', () => post('/life/pomo/stop', {}), 'bad', 'x'));
    else {
      const pMin = el('input', { placeholder: '25', inputmode: 'numeric', 'aria-label': 'Minute' }), pRounds = el('input', { placeholder: '1', inputmode: 'numeric', 'aria-label': 'Round' }), pLabel = el('input', { placeholder: 'Kis kaam ke liye (optional)', 'aria-label': 'Label' });
      pm.append(el('div', { class: 'two' }, field('Minute', pMin), field('Round', pRounds)), field('Label', pLabel), btn('Shuru karo', () => post('/life/pomo', { minutes: pMin.value, rounds: pRounds.value, label: pLabel.value }), 'pri', 'play'),
        el('p', { class: 'faint' }, 'Ping Telegram par aati hai. Cron 5 minute ke gap se chalta hai, to ping 0 se 5 minute late ho sakti hai.'));
    }
    A.append(pm);

    // Tasks
    const tTitle = el('input', { placeholder: 'Naya task (jaise: report bhejna)', 'aria-label': 'Naya task' }), tDue = el('input', { placeholder: 'Due: aaj / kal / monday (optional)', 'aria-label': 'Due' });
    tTitle.addEventListener('keydown', (e) => { if (e.key === 'Enter') post('/life/task', { title: tTitle.value, due: tDue.value }); });
    A.append(card('tasks', 'Naya task', [tTitle, tDue, btn('Task jodo', () => post('/life/task', { title: tTitle.value, due: tDue.value }), 'pri', 'plus')]));
    A.append(card('check', `Tasks (${d.tasks.length})`, d.tasks.length ? el('div', { class: 'list' }, d.tasks.map((t) => {
      const cb = el('input', { type: 'checkbox', 'aria-label': 'Ho gaya: ' + t.title });
      cb.addEventListener('change', () => post('/life/task/' + t.id + '/done', {}));
      return el('div', { class: 'li' }, cb, el('div', { class: 'body' }, el('div', { class: 'ttl' }, t.title), el('div', { class: 'meta' }, `#${t.id}${t.due_day ? '  ·  ' + t.due_day : ''}${t.tag ? '  ·  #' + t.tag : ''}`)), t.prio === 1 ? el('span', { class: 'badge bad' }, 'Zaroori') : null,
        ibtn('trash', 'Task hatao', async () => { if (await confirmDialog('Ye task hata doon?', t.title)) post('/life/task/' + t.id + '/delete', {}); }, 'ghost sm'));
    })) : empty('check', 'Koi open task nahi', 'Upar se naya task jodo.')));

    // Habits
    A.append(card('flame', 'Habits', d.habits.length ? el('div', { class: 'list' }, d.habits.map((h) => el('div', { class: 'li' },
      el('div', { class: 'body' }, el('div', { class: 'ttl' }, h.name), el('div', { class: 'meta' }, `Streak ${h.streak} din  ·  hafte mein ${h.week}/7`), progress((h.week / 7) * 100, 'ok')),
      h.doneToday ? el('span', { class: 'badge ok' }, icon('check'), 'Ho gaya') : btn('Aaj ho gaya', () => post('/life/habit', { name: h.name }), 'sm', 'check')))) : empty('flame', 'Koi habit nahi', 'Telegram par /habit add water bhejo.')));

    // ======================= PAISE =======================
    const bud = d.spend.budget; const used = bud ? (d.spend.month / bud) * 100 : 0;
    P.append(el('div', { class: 'grid g3' },
      el('div', { class: 'stat info' }, el('span', { class: 'l' }, icon('wallet'), 'Aaj'), el('span', { class: 'v' }, rs(d.spend.today))),
      el('div', { class: 'stat info' }, el('span', { class: 'l' }, icon('calendar'), 'Is mahine'), el('span', { class: 'v' }, rs(d.spend.month))),
      el('div', { class: 'stat info' }, el('span', { class: 'l' }, icon('target'), 'Budget'), el('span', { class: 'v' }, bud ? rs(bud) : '—'), el('span', { class: 's' }, bud ? (d.spend.month > bud ? rs(d.spend.month - bud) + ' zyada' : rs(bud - d.spend.month) + ' baaki') : 'Set nahi'))));
    if (bud) P.append(card('target', 'Mahine ka budget', [progress(used, used >= 100 ? 'bad' : used >= 80 ? 'warn' : 'ok'), el('div', { class: 'faint' }, `${Math.round(used)}% use ho gaya`)]));
    const eAmt = el('input', { placeholder: '250', inputmode: 'decimal', 'aria-label': 'Kharcha rupaye' }), eCat = el('input', { placeholder: 'food, travel...', 'aria-label': 'Category' });
    P.append(card('plus', 'Kharcha jodo', [el('div', { class: 'two' }, field('Rupaye', eAmt), field('Category', eCat)), btn('Kharcha jodo', () => post('/life/expense', { amount: eAmt.value, category: eCat.value }), 'pri', 'plus')]));

    // bill photo: cropped in the browser, sent once, nothing is saved until you press Save
    const bill = card('camera', 'Bill ki photo se kharcha');
    const file = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Bill ki photo' });
    const cv = el('canvas', { id: 'billCanvas' }); cv.hidden = true;
    const cropTop = el('input', { type: 'range', min: '0', max: '80', value: '0', 'aria-label': 'Upar se hatao' }), cropBot = el('input', { type: 'range', min: '0', max: '80', value: '0', 'aria-label': 'Neeche se hatao' });
    const ack = el('input', { type: 'checkbox', id: 'billAck' });
    const billMsg = el('p', { class: 'note', role: 'status' });
    const draftBox = el('div', { class: 'stack' });
    let img = null;
    const draw = () => {
      if (!img) return;
      const sy = Math.round(img.naturalHeight * (Number(cropTop.value) / 100));
      const sh = Math.max(20, Math.round(img.naturalHeight * (1 - (Number(cropTop.value) + Number(cropBot.value)) / 100)));
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, sh));
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(sh * k));
      cv.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, cv.width, cv.height);
      cv.hidden = false;
    };
    cropTop.addEventListener('input', draw); cropBot.addEventListener('input', draw);
    file.addEventListener('change', () => {
      const f = file.files[0]; if (!f) return;
      if (!/^image\//.test(f.type)) { billMsg.textContent = 'Sirf photo (image) chunni hai.'; return; }
      const fr = new FileReader(); // data: URL (the dashboard's security policy allows data: images, not blob:)
      fr.onload = () => { const im = new Image(); im.onload = () => { img = im; draw(); billMsg.textContent = 'Jis hisse mein card/bank number ho use slider se hata do.'; }; im.onerror = () => { billMsg.textContent = 'Ye photo khul nahi payi.'; }; im.src = fr.result; };
      fr.readAsDataURL(f);
    });
    const readBtn = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
      if (!img) { billMsg.textContent = 'Pehle bill ki photo chuno.'; return; }
      if (!ack.checked) { billMsg.textContent = 'Pehle tick karo ki card/bank number nahi dikh raha.'; return; }
      billMsg.textContent = 'Padh rahi hoon...'; draftBox.replaceChildren();
      const data = cv.toDataURL('image/jpeg', 0.82).split(',')[1];
      const r = await post('/life/bill', { mime: 'image/jpeg', data, ack: true }, false);
      if (!r) { billMsg.textContent = ''; return; }
      const x = r.draft;
      const amt = el('input', { value: String(x.amount), inputmode: 'decimal', id: 'billAmt' });
      const cat = el('input', { value: x.category, id: 'billCat' }), note = el('input', { value: x.note, id: 'billNote' }), day = el('input', { value: x.day, id: 'billDay' });
      billMsg.textContent = x.sensitive ? 'Photo mein card/bank jaisi detail dikh rahi thi. Wo mere paas save nahi hui. Agli baar us hisse ko crop kar dena.' : 'Ye draft hai. Theek ho to Save dabao.';
      draftBox.append(el('div', { class: 'two' }, field('Total', amt), field('Category', cat)), el('div', { class: 'two' }, field('Dukaan / note', note), field('Tareekh', day)),
        btn('Save kharcha (ek total)', () => post('/life/expense', { amount: amt.value, category: cat.value, note: note.value, day: day.value }), 'pri', 'check'));
      // Kai items padhe gaye to har item alag editable row mein; "Alag-alag save" har item ko apni category ke saath alag kharcha banata hai.
      if (x.items && x.items.length) {
        const rows = el('div', { id: 'billItems', class: 'stack' }), sumNote = el('p', { class: 'faint', id: 'billSum' });
        const live = () => {
          const list = [...rows.children]; const sum = list.reduce((a, r) => a + (Number(String(r._amt.value).replace(/,/g, '')) || 0), 0);
          const t = Number(String(amt.value).replace(/,/g, '')) || 0;
          sumNote.textContent = `Items ka jod Rs ${Math.round(sum * 100) / 100} (${list.length} item). ` + (Math.abs(sum - t) < 0.5 ? 'Bill ke total se mel khaata hai.' : `Bill ka total Rs ${t} hai, farq Rs ${Math.round(Math.abs(sum - t) * 100) / 100} (tax/discount ho sakta hai). Dekh lo.`);
        };
        for (const it of x.items) {
          const n = el('input', { value: it.name, 'aria-label': 'Item' }), a = el('input', { value: String(it.amount), inputmode: 'decimal', 'aria-label': 'Rakam' }), c2 = el('input', { value: it.category, 'aria-label': 'Category' });
          const row = el('div', { class: 'row' }, el('div', { class: 'grow' }, n), el('div', { class: 'grow' }, a), el('div', { class: 'grow' }, c2), ibtn('x', 'Hatao', () => { row.remove(); live(); }, 'bad sm'));
          a.addEventListener('input', live);
          row._n = n; row._amt = a; row._cat = c2; rows.append(row);
        }
        amt.addEventListener('input', live);
        draftBox.append(secH('Items'), rows, sumNote, el('button', { class: 'btn', id: 'billSplitBtn', type: 'button', onclick: () => {
          const items = [...rows.children].map((r) => ({ name: r._n.value, amount: r._amt.value, category: r._cat.value }));
          if (!items.length) { billMsg.textContent = 'Koi item bacha nahi. "Save kharcha (ek total)" use karo.'; return; }
          post('/life/expense/split', { items, day: day.value, shop: note.value });
        } }, 'Alag-alag save'));
        live();
      }
    } }, icon('sparkles'), 'Bill padho');
    bill.append(file, cv, field('Upar se kitna hatana hai', cropTop), field('Neeche se kitna hatana hai', cropBot),
      el('label', { class: 'row dim' }, ack, el('span', { class: 'grow' }, 'Is photo mein card ya bank number nahi dikh raha (ya maine hata diya)')),
      readBtn, billMsg, draftBox, el('p', { class: 'faint' }, 'Photo AI (Gemini) ko ek baar jaati hai, store nahi hoti. Sirf total, category, dukaan, tareekh aur items ke naam/rakam liye jaate hain.'));
    P.append(bill);

    if (d.months.some((m) => m.amount > 0)) P.append(card('chart', 'Pichhle 6 mahine', [colChart(d.months, (m) => monthLabel(m.month)), d.monthsNote ? el('p', { class: 'faint' }, d.monthsNote) : null]));
    if (d.spend.byCategory.length) P.append(card('chart', 'Is mahine, category ke hisaab se', hbars(d.spend.byCategory, (r) => r.category)));
    if (d.spend.last14.some((r) => r.amount > 0)) P.append(card('chart', 'Pichhle 14 din', colChart(d.spend.last14, (r) => r.day.slice(8))));
    const csv = async (range) => {
      try {
        const res = await api('/life/expenses.csv?range=' + range);
        if (!res.ok) { toast((await res.json().catch(() => ({}))).error || 'CSV nahi bani.', 'bad'); return; }
        downloadBlob(await res.blob(), 'kira-kharcha-' + range + '.csv');
      } catch (e) { toast(String(e.message || e), 'bad'); }
    };
    P.append(card('download', 'Kharche ki CSV', el('div', { class: 'row' }, btn('Is mahine ki', () => csv('month'), '', 'download'), btn('Poori', () => csv('all'), '', 'download'))));
    if (d.recentExpenses.length) P.append(card('history', 'Naye kharche', el('div', { class: 'list' }, d.recentExpenses.map((e) => delItem(`${rs(e.amount)}  ·  ${e.category}${e.note ? '  ·  ' + e.note : ''}`, `#${e.id}  ·  ${e.day.slice(5)}`, '/life/expense/' + e.id + '/delete', 'Ye kharcha hata doon?')))));
    P.append(card('users', 'Udhaar', [el('div', { class: 'pre' }, d.ledger), d.ledgerItems.length ? el('div', { class: 'list' }, d.ledgerItems.map((l) => delItem(`${l.who}  ${l.amount > 0 ? '+' : '-'}${rs(Math.abs(l.amount))}${l.note ? ' (' + l.note + ')' : ''}`, '#' + l.id, '/life/ledger/' + l.id + '/delete', 'Udhaar ki ye entry hata doon?'))) : null]));

    // ======================= NOTES =======================
    const nText = el('textarea', { rows: '2', placeholder: 'Likho... #tag laga sakte ho', id: 'noteText', 'aria-label': 'Note' });
    const nKind = el('select', { id: 'noteKind', 'aria-label': 'Kind' }, opt('note', 'Note'), opt('idea', 'Idea'));
    const nFind = el('input', { type: 'search', placeholder: 'Dhoondho (shabd ya #tag)', id: 'noteFind', 'aria-label': 'Notes dhoondho' });
    const nList = el('div', { id: 'noteList', class: 'stack' });
    const tagStr = (n) => (n.tags ? ' ' + n.tags.split(' ').map((t) => '#' + t).join(' ') : '');
    const paintNotes = (items) => {
      nList.replaceChildren();
      for (const n of items) {
        const c = el('section', { class: 'card' });
        const show = () => {
          c.replaceChildren(el('div', { class: 'row' }, el('span', { class: 'badge ' + (n.pinned ? 'warn' : 'acc') }, icon(n.pinned ? 'pushpin' : n.kind === 'idea' ? 'bulb' : 'note'), n.pinned ? 'Pinned' : n.kind === 'idea' ? 'Idea' : 'Note'), el('span', { class: 'faint' }, '#' + n.id)),
            el('div', { class: 'pre' }, n.text + tagStr(n)),
            el('div', { class: 'row' }, el('button', { class: 'btn sm pinBtn', type: 'button', onclick: () => post('/life/note/' + n.id + '/pin', { on: !n.pinned }) }, icon('pushpin'), n.pinned ? 'Unpin' : 'Pin'),
              el('button', { class: 'btn sm editBtn', type: 'button', onclick: edit }, icon('edit'), 'Badlo'),
              el('button', { class: 'btn sm bad', type: 'button', onclick: async () => { if (await confirmDialog('Ye note hata doon?', n.text.slice(0, 120))) post('/life/note/' + n.id + '/delete', {}); } }, icon('trash'), 'Hatao')));
        };
        const edit = () => {
          const box = el('textarea', { rows: '3', class: 'noteEdit', 'aria-label': 'Note badlo' }); box.value = n.text + tagStr(n);
          c.replaceChildren(box, el('div', { class: 'row' }, btn('Badlav save', () => post('/life/note/' + n.id + '/edit', { text: box.value }), 'pri sm', 'check'), btn('Raho', show, 'sm ghost')));
        };
        show(); nList.append(c);
      }
      if (!items.length) nList.append(empty('note', 'Kuch nahi mila'));
    };
    const findNotes = async () => {
      const q = nFind.value.trim();
      const qs = q.startsWith('#') ? 'tag=' + encodeURIComponent(q.slice(1)) : 'q=' + encodeURIComponent(q);
      try { const r = await getJson('/life/notes?' + qs); if (r.error) { toast(r.error, 'bad'); return; } paintNotes(r.items); } catch (e) { toast(String(e.message || e), 'bad'); }
    };
    nFind.addEventListener('keydown', (e) => { if (e.key === 'Enter') findNotes(); });
    paintNotes(d.notes);
    N.append(card('note', 'Naya note / idea', [nText, el('div', { class: 'row' }, el('div', { class: 'grow' }, nKind), btn('Save', () => post('/life/note', { text: nText.value, kind: nKind.value }), 'pri', 'check'))]),
      card('search', 'Notes dhoondho', el('div', { class: 'row' }, el('div', { class: 'grow' }, nFind), btn('Dhoondho', findNotes, '', 'search'))), nList);
    if (d.diary.length) N.append(secH('Diary (naye)'), card('book', '', el('div', { class: 'list' }, d.diary.map((j) => delItem(j.text, `#${j.id}  ·  ${j.day}${j.mood ? '  ·  mood ' + j.mood + '/5' : ''}`, '/life/journal/' + j.id + '/delete', 'Ye diary entry hata doon?')))));
    if (d.people.length) N.append(secH('Log'), card('users', '', el('div', { class: 'list' }, d.people.map((p) => el('div', { class: 'li' }, el('div', { class: 'avatar' }, initial(p.name)), el('div', { class: 'body' }, el('div', { class: 'ttl' }, p.name), p.relation ? el('div', { class: 'meta' }, p.relation) : null),
      ibtn('trash', 'Hatao', async () => { if (await confirmDialog(p.name + ' ko hata doon?', '')) post('/life/person/' + p.id + '/delete', {}); }, 'ghost sm'))))));

    // ======================= YAAD =======================
    const bText = el('input', { placeholder: 'Kya? (jaise: Bijli bill)', id: 'beforeText', 'aria-label': 'Kya yaad dilana hai' });
    const bOff = el('select', { id: 'beforeOff', 'aria-label': 'Kitne din pehle' }, opt('1', '1 din pehle'), opt('2', '2 din pehle'), opt('3', '3 din pehle'), opt('7', '7 din pehle'), opt('2,0', '2 din pehle + usi din'), opt('1,0', '1 din pehle + usi din'), opt('0', 'Usi din'));
    const bRep = el('select', { id: 'beforeRep', 'aria-label': 'Kitni baar' }, opt('once', 'Ek baar'), opt('monthly', 'Har mahine (isi tareekh ko)'), opt('yearly', 'Har saal'));
    const bDate = el('input', { type: 'date', id: 'beforeDate', 'aria-label': 'Tareekh' }), bTime = el('input', { type: 'time', value: '09:00', id: 'beforeTime', 'aria-label': 'Samay' });
    let editingId = 0;
    const bSave = el('button', { class: 'btn pri', id: 'beforeSave', type: 'button', onclick: () => {
      const body = { text: bText.value, offsets: bOff.value, repeat: bRep.value, date: bDate.value, time: bTime.value };
      post(editingId ? '/life/before/' + editingId + '/edit' : '/life/before', body);
    } }, icon('bell'), 'Reminder lagao');
    const bCancel = el('button', { class: 'btn ghost', type: 'button', onclick: () => { editingId = 0; bText.value = ''; bSave.replaceChildren(icon('bell'), 'Reminder lagao'); bCancel.hidden = true; } }, 'Badlav raho'); bCancel.hidden = true;
    const startEdit = (x) => {
      editingId = x.id; bText.value = x.text;
      if (![...bOff.options].some((o) => o.value === x.form.offsets)) bOff.append(opt(x.form.offsets, x.form.offsets + ' din pehle'));
      bOff.value = x.form.offsets; bRep.value = x.form.repeat; bDate.value = x.form.date; bTime.value = x.form.time;
      bSave.replaceChildren(icon('check'), 'Badlav save (#' + x.id + ')'); bCancel.hidden = false; bText.focus(); bText.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    Y.append(card('bell', 'Din pehle yaad dilao', [field('Kya?', bText), el('div', { class: 'two' }, field('Kab', bOff), field('Kitni baar', bRep)), el('div', { class: 'two' }, field('Tareekh', bDate), field('Samay', bTime)), el('div', { class: 'row' }, bSave, bCancel)]));
    Y.append(card('calendar', 'Lage hue reminders', d.datedItems.length ? el('div', { class: 'list' }, d.datedItems.map((x) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'ttl' }, x.text), el('div', { class: 'meta' }, `#${x.id}  ·  ${x.when}`)),
      ibtn('edit', 'Badlo', () => startEdit(x), 'ghost sm editBtn'), ibtn('trash', 'Hatao', async () => { if (await confirmDialog('Ye reminder band karoon?', x.text)) post('/life/before/' + x.id + '/delete', {}); }, 'ghost sm')))) : empty('calendar', 'Koi "din pehle" reminder nahi')));
    if (d.birthdays.length) Y.append(card('gift', 'Janamdin', el('div', { class: 'list' }, d.birthdays.map((b) => el('div', { class: 'li' }, el('div', { class: 'avatar' }, initial(b.name)), el('div', { class: 'body' }, el('div', { class: 'ttl' }, b.name), el('div', { class: 'meta' }, (b.days === 0 ? 'AAJ' : b.days + ' din baad') + (b.turns ? ` (${b.turns} saal)` : ''))))))));
    if (d.goals.length) Y.append(card('target', 'Goals', el('div', { class: 'list' }, d.goals.map((g) => { const pct = Math.round((g.progress / g.target) * 100); return el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'row' }, el('div', { class: 'ttl grow' }, g.title), el('b', {}, pct + '%')), el('div', { class: 'meta' }, `#${g.id}  ·  ${g.progress}/${g.target} ${g.unit}`), progress(pct, pct >= 100 ? 'ok' : ''))); }))));
    Y.append(card('tasks', 'Lists', el('div', { class: 'pre' }, d.lists)));
    if (d.cardsDue) Y.append(el('div', { class: 'badge acc' }, icon('book'), `Flashcards due: ${d.cardsDue} (Telegram par /review)`));

    v.append(seg, ...Object.values(panels)); setSub(lifeSub);
  },

  Fitness: async (v) => {
    const d = await getJson('/fitness/today');
    if (d.error) return v.append(card('lock', 'Fitness', el('p', { class: 'dim' }, d.error)));
    const w = d.view, plan = !!(w && w.hasPlan);
    const reload = () => openTab('Fitness', true);
    const act = async (path, method, body) => {
      let r; try { r = await send(path, method, body); } catch (e) { toast(String(e.message || e), 'bad'); return null; }
      if (r.error) { toast(r.error, 'bad'); return null; }
      toast(r.text || 'Ho gaya.'); reload(); return r;
    };
    const log = (body) => act('/fitness/log', 'POST', body);
    const openApp = btn('FITNESS APP KHOLO (timer, dhyaan, plan)', () => { location.href = '/fitness/'; }, 'pri', 'external');
    const report = async (kind, title) => {
      let r; try { r = await getJson('/fitness/report?kind=' + kind); } catch (e) { return toast(String(e.message || e), 'bad'); }
      if (r.error) return toast(r.error, 'bad');
      const box = el('div', { class: 'dim' }, r.text); box.style.whiteSpace = 'pre-wrap';
      openSheet(title, box);
    };
    if (!d.linked || !plan) {
      v.append(card('flame', 'Fitness', [
        el('p', { class: 'dim' }, d.linked ? 'Aaj ka plan abhi sync nahi hua. Fitness app ek baar kholo, phir yahan sab dikhega.' : 'Fitness app abhi juda nahi hai. App ek baar kholo (isi login se), phir yahan sab dikhega.'),
        openApp]));
    } else {
      const done = w.tasks.filter((t) => t.d).length, total = w.tasks.length;
      v.append(el('div', { class: 'grid g2' },
        stat('check', 'Kaam', `${done}/${total}`, w.streak ? `Streak ${w.streak} din (best ${w.best})` : '', () => {}),
        stat('activity', 'Paani', `${w.water}/${w.waterGoal}`, 'glass', () => {}),
        stat('flame', 'Kcal', `${w.eat}/${w.goalKcal}`, 'khaya / target', () => {}),
        stat('target', 'Protein', `${w.protein}/${w.goalProtein} g`, '', () => {})));
      v.append(progress(total ? (done / total) * 100 : 0));
      if (w.pending) v.append(el('p', { class: 'dim' }, `${w.pending} entry app mein judna baaki hai (app kholte hi jud jayengi). Yahan abhi bhi dikh rahi hain.`));
      v.append(card('activity', 'Paani', el('div', { class: 'row' }, btn('-1', () => log({ kind: 'water', glasses: -1 }), 'sm ghost'), btn('+1 glass', () => log({ kind: 'water', glasses: 1 }), 'pri', 'plus'), btn('+2 glass', () => log({ kind: 'water', glasses: 2 }), '', 'plus'))));
      const row = (t, tick) => el('div', { class: 'li' }, tick, el('div', { class: 'body' }, t));
      v.append(card('tasks', 'Aaj ke kaam', el('div', { class: 'list' }, w.tasks.map((t) => row(t.t, t.d ? icon('check') : btn('Ho gaya', () => log({ kind: 'task', task: t.id }), 'sm', 'check'))), w.customs.map((c) => row(c.t, c.d ? icon('check') : el('span', { class: 'dim' }, 'app mein tick')))), null));
      if (w.workout) v.append(card('timer', 'Workout: ' + w.workout.t, [el('p', { class: 'dim' }, `~${w.workout.kc} kcal, ${w.workout.it.length} exercise. Timer ke saath chalane ke liye app kholo.`), el('div', { class: 'list' }, w.workout.it.map((e, i) => row(`${i + 1}. ${e.n}${e.s ? ' x' + e.s : ''}`, null))), w.woDone ? el('p', { class: 'dim' }, 'Workout ho gaya.') : btn('Workout ho gaya', () => log({ kind: 'task', task: 'wo' }), 'pri', 'check')]));
      if (w.meals.length) v.append(card('book', 'Aaj ke meals', el('div', { class: 'list' }, w.meals.map((m) => row(`${m.t}: ${m.x} (${m.k} kcal, ${m.p} g)`, m.d ? icon('check') : btn('Khaya', () => log({ kind: 'task', task: m.id }), 'sm', 'check')))), null));
    }
    // ---- logging forms (work even before the app is linked: they wait and are applied when it opens)
    const fName = el('input', { placeholder: 'paneer wrap', 'aria-label': 'Khane ka naam' }), fKcal = el('input', { placeholder: '300', inputmode: 'numeric', 'aria-label': 'Kcal' }), fPro = el('input', { placeholder: '20', inputmode: 'numeric', 'aria-label': 'Protein gram' });
    v.append(card('plus', 'Extra khana jodo', [el('div', { class: 'two' }, field('Kya khaya', fName), field('Kcal', fKcal)), field('Protein (g, optional)', fPro), btn('Jodo', () => log({ kind: 'food', name: fName.value, kcal: fKcal.value, protein: fPro.value || undefined }), 'pri', 'plus')]));
    const wKg = el('input', { placeholder: '73.5', inputmode: 'decimal', 'aria-label': 'Weight kg' }), wWaist = el('input', { placeholder: '96', inputmode: 'decimal', 'aria-label': 'Kamar cm' });
    v.append(card('chart', 'Weight aur kamar', [el('div', { class: 'two' }, field('Weight (kg)', wKg), field('Kamar (cm, optional)', wWaist)), el('div', { class: 'row' }, btn('Likho', () => log({ kind: 'weight', kg: wKg.value, waist: wWaist.value || undefined }), 'pri', 'check'), btn('Progress dekho', () => report('progress', 'Weight aur kamar'), '', 'trending'))]));
    const cText = el('input', { placeholder: 'kal ke liye dumbbell nikalo', 'aria-label': 'Apna kaam' });
    v.append(card('note', 'Apna kaam jodo', [field('Aaj ki fitness list mein', cText), btn('Jodo', () => log({ kind: 'custom', text: cText.value }), 'pri', 'plus')]));
    v.append(card('history', 'Report', el('div', { class: 'row' }, btn('Pichhle 7 din', () => report('week', 'Pichhle 7 din'), '', 'calendar'), btn('Weight progress', () => report('progress', 'Weight aur kamar'), '', 'trending'))));
    const nTime = el('input', { placeholder: '19:30', value: d.nudge === 'off' ? '' : d.nudge, 'aria-label': 'Nudge samay' });
    v.append(card('bell', 'Shaam ka yaad dilana', [el('p', { class: 'dim' }, d.nudge === 'off' ? 'Abhi band hai.' : `Roz ${d.nudge} IST par, sirf jab kaam baaki hon.`), field('Samay (17:00 se 22:00)', nTime), el('div', { class: 'row' }, btn('Samay set karo', () => act('/fitness/nudge', 'POST', { value: nTime.value }), 'pri', 'clock'), btn('Band karo', () => act('/fitness/nudge', 'POST', { value: 'off' }), 'ghost', 'mute'))]));
    if (plan) v.append(el('p', { class: 'dim' }, 'Aakhri sync: ' + ago(w.syncedAt)));
    v.append(openApp);
  },
  Meetings: async (v) => {
    const { items } = await getJson('/meetings');
    if (!items.length) return v.append(card('', '', empty('video', 'Abhi koi meeting summary nahi', 'Phone app ka Meeting mode use karo.')));
    for (const m of items) v.append(card('video', m.title, [el('div', { class: 'faint' }, when(m.ts)), el('div', { class: 'pre' }, m.summary),
      m.actions.length ? el('div', {}, el('div', { class: 'lbl' }, 'Kaam'), el('div', { class: 'list' }, m.actions.map((a) => el('div', { class: 'li' }, icon('check'), el('div', { class: 'body' }, a))))) : null]));
  },
  Audit: async (v) => {
    const { items } = await getJson('/audit');
    if (!items.length) return v.append(card('', '', empty('history', 'Audit log khaali hai')));
    const q = el('input', { type: 'search', placeholder: `${items.length} entries mein dhoondho (tool, status...)`, 'aria-label': 'Audit dhoondho' });
    const list = el('div', { class: 'stack' });
    const paint = () => {
      const s = q.value.trim().toLowerCase(); list.replaceChildren();
      for (const a of items.filter((x) => !s || `${x.tool} ${x.level} ${x.status} ${x.detail || ''}`.toLowerCase().includes(s))) {
        const bad = /fail|error|denied|blocked|reject/i.test(a.status), good = /ok|done|success|approved/i.test(a.status);
        list.append(el('section', { class: 'card' }, el('div', { class: 'row' }, el('b', { class: 'mono' }, a.tool), el('span', { class: 'badge' }, a.level), el('span', { class: 'badge ' + (bad ? 'bad' : good ? 'ok' : '') }, a.status), el('span', { class: 'grow' }), el('span', { class: 'faint' }, when(a.ts))), a.detail ? el('div', { class: 'faint pre' }, a.detail) : null));
      }
      if (!list.children.length) list.append(empty('search', 'Kuch nahi mila'));
    };
    q.addEventListener('input', paint); v.append(q, list); paint();
  },
  Devices: async (v) => {
    const { items, me } = await getJson('/devices');
    const codeBox = el('div', { class: 'stack' });
    v.append(card('phone', 'Naya device jodo', [el('p', { class: 'dim' }, 'Phone ya doosre browser ke liye 10 minute ka ek-baar wala code banao.'), codeBox,
      el('div', { class: 'row' }, btn('Naya device code', async () => { const r = await send('/pair/new', 'POST', {}); codeBox.replaceChildren(el('div', { class: 'hero-t grad mono' }, r.code), el('p', { class: 'faint' }, `10 minute, ek baar. Server: ${r.server}`), btn('Code copy karo', () => copyText(r.code), 'sm', 'copy')); }, 'pri', 'plus'),
        btn('Is browser se logout', async () => { if (await confirmDialog('Logout karna hai?', 'Dobara jodne ke liye naya /pair code lagega.', 'Logout')) { store.del(KEY); show(); } }, '', 'logout'))], null, 'hl'));
    v.append(secH(`Jude hue devices (${items.length})`));
    for (const d of items) v.append(card('', '', el('div', { class: 'row' }, el('div', { class: 'avatar' }, icon('phone')), el('div', { class: 'grow' }, el('div', { class: 'ttl' }, d.name), el('div', { class: 'faint mono' }, d.id)),
      d.id === me ? el('span', { class: 'badge acc' }, 'Ye browser') : null, d.revoked ? el('span', { class: 'badge bad' }, 'Hataya gaya') : (d.id === me ? null : btn('Revoke', async () => { if (await confirmDialog('Is device ko hata doon?', d.name)) { await api('/devices/' + d.id, { method: 'DELETE' }); toast('Device hata diya'); openTab('Devices', true); } }, 'bad sm')))));
  },
  Backup: async (v) => {
    const msg = el('p', { class: 'note', role: 'status' });
    v.append(card('archive', 'Backup lo', [el('p', { class: 'dim' }, 'Backup mein yaadein, reminders, watchlist, rules, holidays, meetings, tasks, habits, diary, kharche, logon, lists, goals aur kuch settings hain. Koi secret ya Google token nahi. Har Sunday 03:30 par Telegram par bhi aata hai.'),
      btn('Backup download', async () => { try { downloadBlob(await (await api('/export')).blob(), 'kira-backup.json'); toast('Backup download ho gaya'); } catch (e) { toast(String(e.message || e), 'bad'); } }, 'pri', 'download')], null, 'hl'));
    const file = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Backup file' });
    v.append(card('upload', 'Restore', [el('p', { class: 'dim' }, 'Sirf wahi cheezen judti hain jo missing hain. Kuch delete nahi hota.'), file,
      btn('Restore karo', async () => {
        if (!file.files[0]) return toast('Pehle backup file chuno', 'bad');
        if (!(await confirmDialog('Backup se missing cheezen jod doon?', 'Kuch delete nahi hoga.', 'Haan, jodo', false))) return;
        try { const r = await api('/restore', { method: 'POST', body: await file.files[0].text() }); const j = await r.json(); msg.textContent = j.say || j.error || ''; toast(j.say || j.error || 'Ho gaya', j.error ? 'bad' : ''); } catch (e) { toast(String(e.message || e), 'bad'); }
      }, '', 'upload'), msg]));
  },
  Settings: async (v) => {
    const choice = (key, def, opts, after) => { const g = el('div', { class: 'seg' }); const paint = () => { const cur = store.get(key, def); for (const b of g.children) b.classList.toggle('on', b.dataset.v === cur); }; for (const [val, label] of opts) g.append(el('button', { type: 'button', 'data-v': val, onclick: () => { store.set(key, val); paint(); if (after) after(val); } }, label)); paint(); return g; };
    const sw = (on, fn) => { const b = el('button', { class: 'switch' + (on ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(!!on) }); b.addEventListener('click', () => { const n = !b.classList.contains('on'); b.classList.toggle('on', n); b.setAttribute('aria-checked', String(n)); fn(n); }); return b; };
    const rowS = (t, s, ctl) => el('div', { class: 'setrow' }, el('div', { class: 't' }, el('b', {}, t), s ? el('span', {}, s) : null), ctl);
    v.append(card('sun', 'Look aur feel', [
      el('div', { class: 'field' }, el('label', {}, 'Theme'), choice('kira_theme', 'auto', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], () => { window.kiraApplyTheme(); syncThemeBtn(); })),
      el('div', { class: 'field' }, el('label', {}, 'Font size'), choice('kira_fs', 'm', [['s', 'Chhota'], ['m', 'Normal'], ['l', 'Bada'], ['xl', 'Bahut bada']], () => window.kiraApplyTheme())),
      rowS('Animations', 'Band karne se phone ki battery bachti hai', sw(store.get('kira_motion', 'on') !== 'off', (n) => { store.set('kira_motion', n ? 'on' : 'off'); window.kiraApplyTheme(); }))]));
    v.append(card('volume', 'Awaaz aur bhasha', [
      rowS('KIRA bolkar jawab de', 'Chat ke jawab awaaz mein sunao', sw(speakOn, (n) => { unlockAudio(); speakOn = n; store.set('kira_speak', n ? '1' : '0'); if (!n) { stopSpeaking(); setOrb('idle'); } })),
      el('div', { class: 'field' }, el('label', {}, 'Bolne ki bhasha (mic)'), choice('kira_lang', 'hi-IN', [['hi-IN', 'हिन्दी'], ['en-IN', 'English']], (x) => { recLang = x; }))]));
    const inst = el('div');
    if (window.__kiraInstall) inst.append(btn('KIRA ko app ki tarah install karo', async () => { const e = window.__kiraInstall; window.__kiraInstall = null; e.prompt(); await e.userChoice; inst.replaceChildren(); }, 'pri', 'download'));
    v.append(card('phone', 'App aur device', [inst, el('p', { class: 'dim' }, 'Browser menu mein "Add to Home screen" / "Install app" se KIRA phone ya laptop par app ki tarah khulti hai.'),
      el('div', { class: 'row' }, btn('Meri location do', async () => { const f = await getFix(); if (!f) return toast('Location ki permission Allow karo', 'bad'); const r = await send('/location', 'POST', f).catch(() => ({})); toast(r.ok ? 'Location mil gayi: ' + (r.place || '') : 'Location save nahi hui', r.ok ? '' : 'bad'); }, '', 'pin'),
        btn('Logout', async () => { if (await confirmDialog('Logout karna hai?', 'Dobara jodne ke liye naya /pair code lagega.', 'Logout')) { store.del(KEY); show(); } }, 'bad', 'logout'))]));
    const KS = [['Ctrl / ⌘ + K', 'Search aur commands'], ['/', 'Chat mein likhna shuru karo'], ['Enter', 'Message bhejo'], ['Shift + Enter', 'Nayi line'], ['Esc', 'Popup band karo']];
    v.append(card('command', 'Keyboard shortcuts', el('div', { class: 'list' }, KS.map(([k, t]) => el('div', { class: 'li' }, el('span', { class: 'kbd' }, k), el('div', { class: 'body dim' }, t))))));
    v.append(card('info', 'KIRA ke baare mein', el('p', { class: 'dim' }, 'Dashboard v3.1. Aapka private single-user assistant. Aapka data sirf aapke server par rehta hai; ye screen server ka text sirf text ki tarah dikhati hai.'), null));
  },
};

// ================= shell: navigation, palette, router =================
const NAV = [
  ['Main', [['Home', 'home', 'Home'], ['Chat', 'chat', 'Chat'], ['Life', 'heart', 'Life'], ['Fitness', 'flame', 'Fitness'], ['Commands', 'terminal', 'Commands']]],
  ['Inbox', [['Approvals', 'shield', 'Approvals'], ['Mail', 'mail', 'Mail'], ['Feed', 'inbox', 'Feed'], ['Meetings', 'video', 'Meetings']]],
  ['Money', [['Portfolio', 'trending', 'Portfolio']]],
  ['Brain', [['AI', 'cpu', 'AI engines'], ['Memory', 'database', 'Memory']]],
  ['System', [['Status', 'activity', 'Status'], ['Audit', 'history', 'Audit log'], ['Devices', 'phone', 'Devices'], ['Backup', 'archive', 'Backup'], ['Settings', 'settings', 'Settings']]],
];
const META = {}; for (const [, items] of NAV) for (const [k, ic, label] of items) META[k] = { ic, label };
const BOTTOM = ['Home', 'Chat', 'Life', 'Approvals'];
let shellBuilt = false;

function syncThemeBtn() {
  const b = $('themeBtn'); if (!b) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  b.replaceChildren(icon(dark ? 'sun' : 'moon')); b.setAttribute('aria-label', dark ? 'Light theme' : 'Dark theme'); b.title = b.getAttribute('aria-label');
}
function setActive(name) {
  for (const b of document.querySelectorAll('[data-tab]')) { const on = b.dataset.tab === name || (b.dataset.tab === 'More' && !BOTTOM.includes(name)); b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
}
function openMore() {
  openSheet('Sab sections', (close) => el('div', { class: 'moregrid' }, Object.keys(META).filter((k) => !BOTTOM.includes(k)).map((k) => tile(META[k].ic, META[k].label, () => { close(); openTab(k); }))));
}
function buildShell() {
  if (shellBuilt) return; shellBuilt = true;
  const nav = $('tabs');
  for (const [group, items] of NAV) {
    nav.append(el('div', { class: 'nav-h' }, group));
    for (const [k, ic, label] of items) nav.append(el('button', { class: 'nav-i', type: 'button', 'data-tab': k, onclick: () => openTab(k) }, icon(ic), label, k === 'Approvals' ? el('span', { class: 'badge bad', 'data-badge': 'approvals', hidden: true }) : null));
  }
  const bn = $('bottomnav');
  for (const k of BOTTOM) bn.append(el('button', { type: 'button', 'data-tab': k, 'aria-label': META[k].label, onclick: () => openTab(k) }, icon(META[k].ic), META[k].label, k === 'Approvals' ? el('span', { class: 'badge', 'data-badge': 'approvals', hidden: true }) : null));
  bn.append(el('button', { type: 'button', 'data-tab': 'More', 'aria-label': 'Aur sections', onclick: openMore }, icon('grid'), 'Aur'));
  $('tbActions').append(ibtn('search', 'Search aur commands (Ctrl+K)', openPalette, 'ghost'), el('button', { class: 'btn icon ghost', id: 'themeBtn', type: 'button', onclick: () => { const dark = document.documentElement.getAttribute('data-theme') === 'dark'; store.set('kira_theme', dark ? 'light' : 'dark'); window.kiraApplyTheme(); syncThemeBtn(); } }), el('span', { class: 'pill ok', id: 'who' }, el('i', { class: 'dot' }), 'Online'));
  $('sideFoot').append(el('button', { class: 'btn ghost', type: 'button', onclick: openPalette }, icon('search'), 'Search', el('span', { class: 'grow' }), el('span', { class: 'kbd' }, '⌘K')));
  syncThemeBtn();
  for (const c of ['core', 'core2']) makeOrb($(c));
}

// ---- command palette (Ctrl/Cmd+K) ----
function openPalette() {
  const items = [];
  for (const k of Object.keys(META)) items.push({ g: 'Jao', ic: META[k].ic, t: META[k].label, run: () => openTab(k) });
  items.push({ g: 'Karo', ic: 'sun', t: 'Theme badlo (light / dark)', run: () => $('themeBtn').click() },
    { g: 'Karo', ic: speakOn ? 'mute' : 'volume', t: speakOn ? 'Voice jawab band karo' : 'Voice jawab chalu karo', run: () => { speakOn = !speakOn; store.set('kira_speak', speakOn ? '1' : '0'); if (!speakOn) stopSpeaking(); toast(speakOn ? 'Voice jawab ON' : 'Voice jawab OFF'); } },
    { g: 'Karo', ic: 'plus', t: 'Naya chat', run: () => { chatLog = []; saveChat(); openTab('Chat'); } },
    { g: 'Karo', ic: 'logout', t: 'Logout', run: async () => { if (await confirmDialog('Logout karna hai?', '', 'Logout')) { store.del(KEY); show(); } } });
  for (const [grp, list] of COMMAND_GROUPS) for (const [label, cmd, tpl] of list) items.push({ g: grp, ic: 'terminal', t: label, hint: cmd || tpl, run: () => { if (cmd) goAsk(cmd); else { pendingAsk = ''; openTab('Chat').then(() => { const ta = document.querySelector('.composer textarea'); if (ta) { ta.value = tpl; ta.dispatchEvent(new Event('input')); ta.focus(); } }); } } });
  let sel = 0, shown = [];
  const input = el('input', { placeholder: 'Kahan jana hai ya KIRA se kya poochna hai?', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Search' });
  const list = el('div', { class: 'pl', role: 'listbox' });
  const { close } = overlay('top', (close) => {
    const pick = (it) => { close(); setTimeout(() => it.run(), 30); };
    const paint = () => {
      const q = input.value.trim().toLowerCase();
      shown = items.filter((i) => !q || (i.t + ' ' + (i.hint || '') + ' ' + i.g).toLowerCase().includes(q)).slice(0, 40);
      if (q) shown.push({ g: 'KIRA se poochho', ic: 'sparkles', t: input.value.trim(), run: () => goAsk(input.value.trim()) });
      sel = Math.min(sel, shown.length - 1); if (sel < 0) sel = 0;
      list.replaceChildren(); let g = '';
      shown.forEach((it, i) => { if (it.g !== g) { g = it.g; list.append(el('div', { class: 'gh' }, g)); } list.append(el('button', { type: 'button', role: 'option', class: i === sel ? 'on' : '', onclick: () => pick(it) }, icon(it.ic), it.t, it.hint ? el('small', { class: 'mono' }, it.hint) : null)); });
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', () => { sel = 0; paint(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); paint(); }
      else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); pick(shown[sel]); }
    });
    paint(); setTimeout(() => input.focus(), 20);
    return el('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true' }, input, list, el('div', { class: 'pfoot' }, el('span', {}, '↑↓ chuno'), el('span', {}, 'Enter kholo'), el('span', {}, 'Esc band')));
  });
  return close;
}

async function openTab(name, keep = false) {
  if (!TABS[name]) name = 'Home';
  const id = ++navId, v = $('view'), y = keep && current === name ? window.scrollY : 0;
  current = name; if (name !== 'Chat') chatApi = null;
  v.className = name === 'Chat' ? 'chat' : '';
  $('pageTitle').textContent = META[name].label; document.title = META[name].label + ' · KIRA';
  setActive(name);
  if (!(keep && v.firstChild)) v.replaceChildren(skeleton());
  const out = el('div', { class: 'page' });
  try { await TABS[name](out); } catch (e) { out.replaceChildren(errorState(e)); }
  if (id !== navId) return; // user already moved on
  v.replaceChildren(out); window.scrollTo(0, y);
  try { history.replaceState(null, '', '#' + name.toLowerCase()); } catch { /* sandboxed */ }
}
function show() {
  const on = !!token();
  $('login').hidden = on; $('shell').hidden = !on;
  if (on) {
    buildShell();
    const h = location.hash.slice(1).toLowerCase();
    const first = Object.keys(TABS).find((k) => k.toLowerCase() === h) || 'Home';
    openTab(first); refreshBadge();
  } else { makeOrb($('bigcore')); setOrb('idle'); setTimeout(() => $('code').focus(), 50); }
}

// ---- login ----
async function pair() {
  const btnEl = $('pairBtn'), msg = $('loginMsg'); const code = $('code').value.trim();
  if (!code) { msg.className = 'msg err'; msg.textContent = 'Pehle 8 akshar ka code likho.'; return; }
  btnEl.disabled = true; msg.className = 'msg'; msg.textContent = 'Jod rahi hoon...';
  try {
    const res = await fetch('/app/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Dashboard' }) });
    const j = await res.json().catch(() => ({}));
    if (j.token) { store.set(KEY, j.token); msg.textContent = ''; show(); } else { msg.className = 'msg err'; msg.textContent = j.error || 'Nahi jud paya.'; }
  } catch { msg.className = 'msg err'; msg.textContent = 'Server tak pahunch nahi paya. Internet dekho.'; }
  btnEl.disabled = false;
}
$('pairBtn').addEventListener('click', pair);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') pair(); });
$('code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

// ---- global behaviour ----
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (token()) openPalette(); return; }
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag) && token() && !document.querySelector('.scrim')) { e.preventDefault(); if (current === 'Chat' && chatApi) chatApi.focus(); else openTab('Chat'); }
});
const setNet = () => { const off = navigator.onLine === false; $('netbar').hidden = !off; const w = $('who'); if (w) { w.className = 'pill ' + (off ? 'bad' : 'ok'); w.replaceChildren(el('i', { class: 'dot' }), off ? 'Offline' : 'Online'); } setOrb(orbState); };
addEventListener('online', () => { setNet(); refreshBadge(); }); addEventListener('offline', setNet);
// keep the bottom bar out of the way while typing on a phone
addEventListener('focusin', (e) => { if (innerWidth < 960 && /INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'checkbox' && e.target.type !== 'range') document.body.classList.add('kb'); });
addEventListener('focusout', () => setTimeout(() => { if (!/INPUT|TEXTAREA/.test((document.activeElement && document.activeElement.tagName) || '')) document.body.classList.remove('kb'); }, 120));
addEventListener('hashchange', () => { if (!token()) return; const k = Object.keys(TABS).find((x) => x.toLowerCase() === location.hash.slice(1).toLowerCase()); if (k && k !== current) openTab(k); });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__kiraInstall = e; });
setInterval(() => { if (token() && !document.hidden) refreshBadge(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && token()) refreshBadge(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => undefined);
show();
