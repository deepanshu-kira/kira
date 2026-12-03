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


// ---- Sci-fi visuals: neural orb (reacts to state) and a drifting particle grid ----
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LOOKS = { idle: [0, 240, 255, 0.05, 1], listen: [140, 255, 255, 0.12, 2], think: [255, 43, 214, 0.09, 4], speak: [0, 240, 255, 0.17, 3] };
const orbs = [];
let orbState = 'idle';
function makeOrb(canvas) { if (canvas) orbs.push({ c: canvas, x: canvas.getContext('2d') }); }
function drawOrbs(t) {
  const [r, g, b, amp, cyc] = LOOKS[orbState] || LOOKS.idle;
  for (const { c, x } of orbs) {
    const w = c.width, h = c.height, cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.2;
    x.clearRect(0, 0, w, h);
    const R = base * (1 + amp * Math.sin(t / 1000 * cyc * 2));
    const glow = x.createRadialGradient(cx, cy, 0, cx, cy, R * 2.6);
    glow.addColorStop(0, `rgba(${r},${g},${b},.55)`); glow.addColorStop(.45, 'rgba(122,92,255,.25)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = glow; x.beginPath(); x.arc(cx, cy, R * 2.6, 0, 7); x.fill();
    const core = x.createRadialGradient(cx - R * .25, cy - R * .25, 0, cx, cy, R);
    core.addColorStop(0, '#ffffff'); core.addColorStop(.3, `rgb(${r},${g},${b})`); core.addColorStop(1, 'rgb(122,92,255)');
    x.fillStyle = core; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
    x.lineWidth = Math.max(1.5, w / 90);
    for (let i = 0; i < 3; i++) {
      const rr = R * (1.5 + i * .42), a0 = (t / 1000) * (i % 2 ? -1 : 1) * (.6 + i * .3) * (orbState === 'think' ? 3 : 1);
      x.strokeStyle = i === 1 ? 'rgba(255,43,214,.85)' : `rgba(${r},${g},${b},.8)`;
      x.beginPath(); x.arc(cx, cy, rr, a0, a0 + 1.3 + i * .5); x.stroke();
      x.strokeStyle = 'rgba(0,240,255,.14)'; x.beginPath(); x.arc(cx, cy, rr, 0, 7); x.stroke();
    }
  }
}
const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() * .8 + .2 }));
function drawBg(t) {
  const c = $('bg'), x = c.getContext('2d'); const W = (c.width = innerWidth), H = (c.height = innerHeight);
  x.fillStyle = '#02040a'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(W * .8, 0, 0, W * .8, 0, H * .8); g.addColorStop(0, 'rgba(122,92,255,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const g2 = x.createRadialGradient(0, H, 0, 0, H, H * .7); g2.addColorStop(0, 'rgba(255,43,214,.16)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g2; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(0,240,255,.07)'; x.lineWidth = 1;
  const gap = 44, off = (t / 60) % gap;
  for (let i = -1; i < W / gap + 1; i++) { x.beginPath(); x.moveTo(i * gap + off, 0); x.lineTo(i * gap + off, H); x.stroke(); }
  for (let j = -1; j < H / gap + 1; j++) { x.beginPath(); x.moveTo(0, j * gap + off); x.lineTo(W, j * gap + off); x.stroke(); }
  for (const s of stars) { s.y = (s.y + s.z * .0004) % 1; x.fillStyle = `rgba(160,245,255,${.25 + s.z * .5})`; x.fillRect(s.x * W, s.y * H, s.z * 2, s.z * 2); }
}
function frame(t) { drawOrbs(t); drawBg(t); if (!reduceMotion) requestAnimationFrame(frame); }
makeOrb($('core')); makeOrb($('bigcore'));
requestAnimationFrame(frame);
const setOrb = (s) => { orbState = s || 'idle'; $('sub').textContent = { idle: 'NEURAL ASSISTANT // ONLINE', listen: 'LISTENING ...', think: 'PROCESSING ...', speak: 'SPEAKING ...' }[orbState]; };

// ---- Voice out: natural female neural voice from the server (/app/tts); falls back to the best female hi-IN/en-IN voice of the device ----
let actx = null, curSrc = null, speakOn = localStorage.getItem('kira_speak') !== '0';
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

// ---- Chat (talk to KIRA on screen) ----
let lifeNote = ''; // last message from a Life-tab action, shown after the tab reloads
const chatLog = [];
let busy = false, recLang = localStorage.getItem('kira_lang') || 'hi-IN';
function bubble(m) {
  const b = el('div', { class: 'b ' + m.who }, el('span', { class: 'who' }, m.who === 'me' ? 'BOSS' : 'KIRA'), m.text);
  for (const p of m.pending || []) {
    const note = el('div', { class: 'msg' });
    const act = (verb) => async () => { note.textContent = (await send(`/approvals/${p.id}/${verb}`, 'POST', {})).say || 'Ho gaya.'; };
    b.append(el('div', { class: 'ap' }, p.preview, el('div', { class: 'row' }, el('button', { class: 'go', onclick: act('approve') }, 'APPROVE'), el('button', { class: 'no', onclick: act('reject') }, 'REJECT')), note));
  }
  return b;
}
const CHIPS = ['Aaj ka plan kya hai?', 'Mail me kya aaya?', 'Tum kya kya kar sakti ho?', 'Lucknow ka mausam', 'Mera portfolio', '१२३४५६ हिंदी में बोलो'];

const TABS = {
  Chat: async (v) => {
    const log = el('div', { class: 'log' });
    const box = el('input', { placeholder: 'Likho ya bolo...', autocomplete: 'off', enterkeyhint: 'send', autocapitalize: 'sentences', lang: 'hi' });
    // newest message first, right under the input
    const paint = () => {
      log.replaceChildren();
      if (!chatLog.length) log.append(el('div', { class: 'welcome' }, el('h2', {}, 'BOSS, BOLIYE.'), 'Likho, mic dabao ya hindi/english me kuch bhi poochho.', el('div', { class: 'chips' }, ...CHIPS.map((c) => el('button', { onclick: () => ask(c) }, c)))));
      else for (const m of [...chatLog].reverse()) log.append(bubble(m));
    };
    const ask = async (text) => {
      text = String(text || '').trim();
      if (!text || busy) return;
      unlockAudio(); stopSpeaking();
      busy = true; box.value = ''; chatLog.push({ who: 'me', text }); paint();
      const typing = el('div', { class: 'b ai typing' }, el('span', { class: 'who' }, 'KIRA'), el('span', { class: 'dots' }, el('span'), el('span'), el('span')));
      log.prepend(typing); setOrb('think');
      let reply = '';
      try {
        if (text.startsWith('/')) { const r = await send('/cmd', 'POST', { text }); chatLog.push({ who: 'ai', text: r.text || r.error || '...', pending: r.pending || [] }); }
        else { const r = await send('/chat', 'POST', { text }); reply = r.spoken || r.say || ''; chatLog.push({ who: 'ai', text: r.say || r.error || '...', pending: r.pending || [] }); }
      }
      catch (e) { chatLog.push({ who: 'ai', text: 'Connection me dikkat: ' + String(e.message || e) }); }
      busy = false; paint(); if (reply) speak(reply); else setOrb('idle');
    };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(box.value); });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = el('button', { class: 'mic', title: 'Bolo' }, '🎤');
    const lang = el('button', { class: 'lang', title: 'Bolne ki bhasha' }, recLang === 'hi-IN' ? 'हिं' : 'EN');
    lang.addEventListener('click', () => { recLang = recLang === 'hi-IN' ? 'en-IN' : 'hi-IN'; localStorage.setItem('kira_lang', recLang); lang.textContent = recLang === 'hi-IN' ? 'हिं' : 'EN'; });
    if (!SR) { mic.hidden = true; lang.hidden = true; }
    mic.addEventListener('click', () => {
      unlockAudio(); stopSpeaking();
      const r = new SR(); r.lang = recLang; r.interimResults = false; r.maxAlternatives = 1;
      mic.classList.add('rec'); setOrb('listen');
      r.onresult = (e) => ask(e.results[0][0].transcript);
      r.onend = () => { mic.classList.remove('rec'); if (!busy) setOrb('idle'); };
      r.onerror = () => undefined;
      r.start();
    });
    const spk = el('button', { title: 'Jawab bolkar sunao' }, speakOn ? '🔊' : '🔇');
    spk.addEventListener('click', () => { unlockAudio(); speakOn = !speakOn; localStorage.setItem('kira_speak', speakOn ? '1' : '0'); spk.textContent = speakOn ? '🔊' : '🔇'; if (!speakOn) { stopSpeaking(); setOrb('idle'); } });
    paint();
    v.append(el('div', {}, el('div', { class: 'composer' }, spk, box, lang, mic, el('button', { class: 'go', onclick: () => ask(box.value) }, '➤')), log));
  },
  Commands: async (v) => {
    const out = el('div', { class: 'card' }, 'Button dabao ya neeche command likho. Result yahin dikhega.');
    const run = async (text) => {
      out.textContent = 'Chal raha hai...';
      try {
        const r = await send('/cmd', 'POST', { text });
        out.textContent = r.text || r.error || 'Ho gaya.';
        for (const p of r.pending || []) {
          const note = el('div', { class: 'msg' });
          const act = (verb) => async () => { note.textContent = (await send(`/approvals/${p.id}/${verb}`, 'POST', {})).say || 'Ho gaya.'; };
          out.append(el('div', { class: 'ap' }, p.preview, el('div', { class: 'row' }, el('button', { class: 'go', onclick: act('approve') }, 'APPROVE'), el('button', { class: 'no', onclick: act('reject') }, 'REJECT')), note));
        }
      } catch (e) { out.textContent = String(e.message || e); }
    };
    const box = el('input', { placeholder: '/rule fall 3   ya   /quote TCS', autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'send' });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && box.value.trim()) { run(box.value.trim()); } });
    const fill = (t) => () => { box.value = t; box.focus(); };
    const GROUPS = [
      ['Stockky (sirf padhna)', [['Online?', '/stockky'], ['Portfolio', '/portfolio'], ['Portfolio demo', '/portfolio demo'], ['Aaj ke trades', '/today'], ['Position Stocks', '/scalp'], ['Watchlist', '/watchlist'], ['Hot picks', '/picks'], ['Price alerts', '/alerts'], ['Global cues', '/global'], ['Quote...', null, '/quote RELIANCE']]],
      ['Briefs', [['Morning', '/brief morning'], ['Market open', '/brief open'], ['Market close', '/brief close'], ['Night', '/brief night'], ['Weekly', '/brief weekly'], ['REAL in brief ON', '/brief_real on'], ['REAL in brief OFF', '/brief_real off']]],
      ['Rules / alerts', [['Meri rules', '/rules'], ['Girne par...', null, '/rule fall 3'], ['Chadhne par...', null, '/rule rise 5 TCS'], ['Upar...', null, '/rule above RELIANCE 3000'], ['Niche...', null, '/rule below INFY 1400'], ['Rule hatao...', null, '/rule_del 1']]],
      ['FRIDAY / samay', [['FRIDAY haal', '/friday'], ['Quiet hours', '/quiet'], ['Quiet set...', null, '/quiet 23:00 07:00'], ['Holidays', '/holiday'], ['Holiday jodo...', null, '/holiday add 2026-12-25 Christmas'], ['Reminders', '/reminders']]],
      ['Life organizer', [['Aaj ka plan', '/plan'], ['Tasks', '/tasks'], ['Kharcha', '/spent today'], ['Habits', '/habits'], ['Sab commands', '/life'], ['Task jodo...', null, '/task Bijli bill due:kal'], ['Kharcha jodo...', null, '/spend 250 food chai']]],
      ['System', [['Status', '/status'], ['Health', '/health'], ['AI haal', '/ai'], ['Yaadein', '/facts'], ['Audit', '/audit'], ['Automations', '/automations'], ['Devices', '/devices'], ['WhatsApp list', '/wa list'], ['Google jodo', '/connect_google'], ['Google (likhna bhi)', '/connect_google write'], ['Backup Telegram par', '/backup'], ['Help', '/help']]],
    ];
    v.append(el('div', { class: 'composer' }, box, el('button', { class: 'go', onclick: () => box.value.trim() && run(box.value.trim()) }, '▶')), out);
    for (const [title, items] of GROUPS) {
      v.append(el('h3', {}, title), el('div', { class: 'row' }, ...items.map(([label, cmd, tpl]) => el('button', { onclick: cmd ? () => run(cmd) : fill(tpl) }, label))));
    }
    v.append(el('p', { class: 'dim' }, 'Jin buttons par "..." hai wo input box mein ek namuna bhar dete hain: usse badalke ▶ dabao.'));
  },
  AI: async (v) => {
    const msg = el('p', { class: 'msg' });
    const BADGE = { ok: '🟢 chal raha hai', cooldown: '🟠 thodi der aaram (5 min)', off: '⚫ band', 'no-key': '🔴 key/setup nahi', capped: '🟠 aaj ka limit poora' };
    const ago = (t) => { if (!t) return '-'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'abhi' : m < 90 ? m + ' min pehle' : Math.round(m / 60) + ' ghante pehle'; };
    const { items } = await getJson('/ai');
    v.append(el('p', { class: 'dim' }, 'KIRA upar se neeche in AI ko try karti hai. Koi AI limit, error ya down ho to wahi poora kaam (baatcheet + tools ka data) agle AI ko turant de diya jata hai. Order badalne ke liye ▲▼ dabao.'));
    const names = items.map((i) => i.name);
    const save = async (body) => { await send('/ai', 'POST', body); openTab('AI'); };
    items.forEach((a, idx) => {
      const test = el('button', {}, 'Test');
      test.addEventListener('click', async () => { test.textContent = '...'; const r = await send('/ai/test', 'POST', { name: a.name }); msg.className = 'msg' + (r.ok ? '' : ' err'); msg.textContent = r.text; test.textContent = 'Test'; });
      v.append(el('div', { class: 'card' },
        `#${a.position}  ${a.label}\n${BADGE[a.status] || a.status}\nAaj: ${a.used}/${a.cap} calls\nModel: ${a.model}\nAakhri safal: ${ago(a.lastOk)}` + (a.lastErr ? `\nAakhri error (${ago(a.lastErrAt)}): ${a.lastErr}` : ''),
        el('div', { class: 'row' },
          el('button', { class: a.enabled ? 'no' : 'go', onclick: () => save({ name: a.name, on: !a.enabled }) }, a.enabled ? 'BAND KARO' : 'CHALU KARO'),
          idx > 0 ? el('button', { onclick: () => { const o = [...names]; [o[idx - 1], o[idx]] = [o[idx], o[idx - 1]]; save({ order: o }); } }, '▲') : '',
          idx < items.length - 1 ? el('button', { onclick: () => { const o = [...names]; [o[idx + 1], o[idx]] = [o[idx], o[idx + 1]]; save({ order: o }); } }, '▼') : '',
          test)));
    });
    v.append(msg);
    v.append(el('p', { class: 'dim' }, 'Gemini aur Groq ki key Cloudflare secrets mein hoti hai (GEMINI_API_KEY, GROQ_API_KEY). Cloudflare Workers AI ko key nahi chahiye, wo free quota se chalta hai.'));
  },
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
  Life: async (v) => {
    const d = await getJson('/life');
    if (d.error) return v.append(el('p', { class: 'err' }, d.error));
    const rs = (n) => 'Rs ' + Math.round(n).toLocaleString('en-IN');
    const msg = el('p', { class: 'msg' }, lifeNote);
    lifeNote = '';
    // Every write goes through the server, which decides what is allowed. Server text is only ever shown with textContent.
    const post = async (path, body, reload = true) => {
      const r = await send(path, 'POST', body);
      if (r.error) { msg.textContent = r.error; return null; }
      if (reload) { lifeNote = r.say || ''; openTab('Life'); }
      return r;
    };
    const opt = (value, label) => el('option', { value }, label);

    // ---- bolke / likhke jaldi entry ("kharcha 200 chai")
    const say = el('input', { placeholder: 'Bolo ya likho: kharcha 200 chai', autocomplete: 'off', enterkeyhint: 'send', lang: 'hi' });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = el('button', { class: 'mic', title: 'Bolo' }, '🎤');
    if (!SR) mic.hidden = true;
    mic.addEventListener('click', () => {
      const r = new SR(); r.lang = recLang; r.interimResults = false; r.maxAlternatives = 1;
      mic.classList.add('rec');
      r.onresult = (e) => { say.value = e.results[0][0].transcript; post('/life/say', { text: say.value }); };
      r.onend = () => mic.classList.remove('rec');
      r.onerror = () => { msg.textContent = 'Mic nahi chala (permission ya network).'; };
      r.start();
    });
    say.addEventListener('keydown', (e) => { if (e.key === 'Enter') post('/life/say', { text: say.value }); });
    v.append(el('h3', {}, 'Bolke likho'), el('div', { class: 'composer', id: 'sayBox' }, say, mic, el('button', { class: 'go', onclick: () => post('/life/say', { text: say.value }) }, '➤')),
      el('p', { class: 'dim' }, 'Jaise: kharcha 200 chai | task report bhejna kal | habit water ho gaya | idea video series #tube | pomodoro 25'), msg);

    // ---- smart salah (sirf aankdon ka hisaab)
    if (d.insights.length) { v.append(el('h3', {}, 'Smart salah')); for (const t of d.insights) v.append(el('div', { class: 'card' }, t)); }

    // ---- Pomodoro
    v.append(el('h3', {}, 'Pomodoro'));
    const pm = el('div', { class: 'card' }, d.pomo.text);
    if (d.pomo.active) pm.append(el('div', { class: 'row' }, el('button', { class: 'no', onclick: () => post('/life/pomo/stop', {}) }, 'Roko')));
    else {
      const pMin = el('input', { placeholder: 'minute (25)', inputmode: 'numeric' }), pRounds = el('input', { placeholder: 'round (1)', inputmode: 'numeric' }), pLabel = el('input', { placeholder: 'kis kaam ke liye (optional)' });
      pm.append(pMin, pRounds, pLabel, el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/pomo', { minutes: pMin.value, rounds: pRounds.value, label: pLabel.value }) }, 'Shuru karo')),
        el('div', { class: 'dim' }, 'Ping Telegram par aati hai. Cron 5 minute ke gap se chalta hai, to ping 0 se 5 minute late ho sakti hai.'));
    }
    v.append(pm);

    // ---- jaldi jodo
    const tTitle = el('input', { placeholder: 'Naya task (jaise: report bhejna)' });
    const tDue = el('input', { placeholder: 'due: aaj / kal / monday (optional)' });
    const eAmt = el('input', { placeholder: 'Kharcha Rs (jaise 250)', inputmode: 'decimal' });
    const eCat = el('input', { placeholder: 'category (food, travel...)' });
    v.append(
      el('h3', {}, 'Jaldi jodo'),
      tTitle, tDue,
      el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/task', { title: tTitle.value, due: tDue.value }) }, 'Task jodo')),
      eAmt, eCat,
      el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/expense', { amount: eAmt.value, category: eCat.value }) }, 'Kharcha jodo')),
    );

    // ---- bill ki photo se kharcha. Photo browser mein hi crop aur chhoti ki jaati hai, phir ek baar bheji jaati hai; kuch save tabhi hota hai jab aap "Save" dabao.
    v.append(el('h3', {}, 'Bill ki photo se kharcha'));
    const bill = el('div', { class: 'card' });
    const file = el('input', { type: 'file', accept: 'image/*' });
    const cv = el('canvas', { id: 'billCanvas' }); cv.hidden = true;
    const cropTop = el('input', { type: 'range', min: '0', max: '80', value: '0' }), cropBot = el('input', { type: 'range', min: '0', max: '80', value: '0' });
    const ack = el('input', { type: 'checkbox', id: 'billAck' });
    const billMsg = el('p', { class: 'msg' });
    const draftBox = el('div'); 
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
    const readBtn = el('button', { class: 'go', onclick: async () => {
      if (!img) { billMsg.textContent = 'Pehle bill ki photo chuno.'; return; }
      if (!ack.checked) { billMsg.textContent = 'Pehle tick karo ki card/bank number nahi dikh raha.'; return; }
      billMsg.textContent = 'Padh rahi hoon...'; draftBox.replaceChildren();
      const data = cv.toDataURL('image/jpeg', 0.82).split(',')[1];
      const r = await post('/life/bill', { mime: 'image/jpeg', data, ack: true }, false);
      if (!r) return;
      const x = r.draft;
      const amt = el('input', { value: String(x.amount), inputmode: 'decimal', id: 'billAmt' });
      const cat = el('input', { value: x.category, id: 'billCat' }), note = el('input', { value: x.note, id: 'billNote' }), day = el('input', { value: x.day, id: 'billDay' });
      billMsg.textContent = x.sensitive ? 'Photo mein card/bank jaisi detail dikh rahi thi. Wo mere paas save nahi hui. Agli baar us hisse ko crop kar dena.' : 'Ye draft hai. Theek ho to Save dabao.';
      draftBox.append(amt, cat, note, day, el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/expense', { amount: amt.value, category: cat.value, note: note.value, day: day.value }) }, 'Save kharcha (ek total)')));
      // Kai items padhe gaye to har item alag editable row mein; "Alag-alag save" har item ko apni category ke saath alag kharcha banata hai.
      if (x.items && x.items.length) {
        const rows = el('div', { id: 'billItems' }), sumNote = el('p', { class: 'dim', id: 'billSum' });
        const live = () => {
          const list = [...rows.children]; const sum = list.reduce((a, r) => a + (Number(String(r._amt.value).replace(/,/g, '')) || 0), 0);
          const t = Number(String(amt.value).replace(/,/g, '')) || 0;
          sumNote.textContent = `Items ka jod Rs ${Math.round(sum * 100) / 100} (${list.length} item). ` + (Math.abs(sum - t) < 0.5 ? 'Bill ke total se mel khaata hai.' : `Bill ka total Rs ${t} hai, farq Rs ${Math.round(Math.abs(sum - t) * 100) / 100} (tax/discount ho sakta hai). Dekh lo.`);
        };
        for (const it of x.items) {
          const row = el('div', { class: 'row' });
          const n = el('input', { value: it.name }), a = el('input', { value: String(it.amount), inputmode: 'decimal' }), c2 = el('input', { value: it.category });
          const rm = el('button', { class: 'no', onclick: () => { row.remove(); live(); } }, 'Hatao');
          a.addEventListener('input', live);
          row._n = n; row._amt = a; row._cat = c2; row.append(n, a, c2, rm); rows.append(row);
        }
        amt.addEventListener('input', live);
        draftBox.append(el('h3', {}, 'Items'), rows, sumNote, el('div', { class: 'row' }, el('button', { class: 'go', id: 'billSplitBtn', onclick: () => {
          const items = [...rows.children].map((r) => ({ name: r._n.value, amount: r._amt.value, category: r._cat.value }));
          if (!items.length) { billMsg.textContent = 'Koi item bacha nahi. "Save kharcha (ek total)" use karo.'; return; }
          post('/life/expense/split', { items, day: day.value, shop: note.value });
        } }, 'Alag-alag save')));
        live();
      }
    } }, 'Bill padho');
    bill.append(file, cv, el('div', { class: 'dim' }, 'Upar se kitna hatana hai'), cropTop, el('div', { class: 'dim' }, 'Neeche se kitna hatana hai'), cropBot,
      el('label', { class: 'dim' }, ack, ' Is photo mein card ya bank number nahi dikh raha (ya maine hata diya)'),
      el('div', { class: 'row' }, readBtn), billMsg, draftBox, el('div', { class: 'dim' }, 'Photo AI (Gemini) ko ek baar jaati hai, store nahi hoti. Sirf total, category, dukaan, tareekh aur items ke naam/rakam liye jaate hain.'));
    v.append(bill);

    v.append(el('h3', {}, 'Tasks'));
    for (const t of d.tasks) v.append(el('div', { class: 'card' }, `#${t.id} ${t.prio === 1 ? '❗ ' : ''}${t.title}${t.due_day ? ' | ' + t.due_day : ''}${t.tag ? ' #' + t.tag : ''}`,
      el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/task/' + t.id + '/done', {}) }, 'Ho gaya'), el('button', { class: 'no', onclick: () => { if (confirm('Ye task hata doon?')) post('/life/task/' + t.id + '/delete', {}); } }, 'Hatao'))));
    if (!d.tasks.length) v.append(el('p', { class: 'dim' }, 'Koi open task nahi.'));
    v.append(el('h3', {}, 'Habits'));
    for (const h of d.habits) v.append(el('div', { class: 'card' }, `${h.doneToday ? '✅' : '⬜'} ${h.name} | streak ${h.streak} din | hafte mein ${h.week}/7`,
      h.doneToday ? '' : el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/habit', { name: h.name }) }, 'Aaj ho gaya'))));
    if (!d.habits.length) v.append(el('p', { class: 'dim' }, 'Koi habit nahi. Telegram par /habit add water.'));
    v.append(el('h3', {}, 'Kharcha'));
    v.append(el('div', { class: 'card' }, `Aaj ${rs(d.spend.today)} | is mahine ${rs(d.spend.month)}${d.spend.budget ? ' | budget ' + rs(d.spend.budget) : ''}`));
    // Simple bar charts made of divs (textContent only). Width is a number we computed, never text from the server.
    const bars = (title, rows, label) => {
      const max = Math.max(1, ...rows.map((r) => r.amount));
      const box = el('div', { class: 'card' }, el('div', { class: 'dim' }, title));
      for (const r of rows) {
        const bar = el('div', {}, '');
        bar.style.cssText = `height:8px;background:var(--cy);border-radius:2px;width:${Math.max(2, Math.round((r.amount / max) * 100))}%;margin:2px 0 6px`;
        box.append(el('div', {}, `${label(r)}: ${rs(r.amount)}`), bar);
      }
      return box;
    };
    if (d.months.some((m) => m.amount > 0)) {
      v.append(bars('Pichhle 6 mahine', d.months.map((m) => ({ month: m.month, amount: m.amount })), (r) => r.month));
      if (d.monthsNote) v.append(el('p', { class: 'dim' }, d.monthsNote));
    }
    const csv = async (range) => {
      const res = await api('/life/expenses.csv?range=' + range);
      if (!res.ok) { msg.textContent = (await res.json().catch(() => ({}))).error || 'CSV nahi bani.'; return; }
      const a = el('a', { href: URL.createObjectURL(await res.blob()), download: 'kira-kharcha-' + range + '.csv' }); document.body.append(a); a.click(); a.remove();
    };
    v.append(el('div', { class: 'row' }, el('button', { onclick: () => csv('month') }, 'Is mahine ki CSV'), el('button', { onclick: () => csv('all') }, 'Poori CSV')));
    // Hatane ke liye: sabse naye kharche (confirm ke baad, phone lock par band).
    const delRow = (text, path, ask) => el('div', { class: 'card' }, text, el('div', { class: 'row' }, el('button', { class: 'no', onclick: () => { if (confirm(ask)) post(path, {}); } }, 'Hatao')));
    if (d.recentExpenses.length) {
      v.append(el('div', { class: 'dim' }, 'Naye kharche (galat ho to hatao)'));
      for (const e of d.recentExpenses) v.append(delRow(`#${e.id} ${e.day.slice(5)} | ${rs(e.amount)} | ${e.category}${e.note ? ' | ' + e.note : ''}`, '/life/expense/' + e.id + '/delete', 'Ye kharcha hata doon?'));
    }
    if (d.spend.byCategory.length) v.append(bars('Is mahine, category ke hisaab se', d.spend.byCategory, (r) => r.category));
    if (d.spend.last14.some((r) => r.amount > 0)) v.append(bars('Pichhle 14 din', d.spend.last14, (r) => r.day.slice(5)));
    if (d.birthdays.length) { v.append(el('h3', {}, 'Janamdin')); for (const b of d.birthdays) v.append(el('div', { class: 'card' }, `${b.name}: ${b.days === 0 ? 'AAJ' : b.days + ' din baad'}${b.turns ? ' (' + b.turns + ' saal)' : ''}`)); }
    if (d.goals.length) { v.append(el('h3', {}, 'Goals')); for (const g of d.goals) v.append(el('div', { class: 'card' }, `#${g.id} ${g.title}: ${g.progress}/${g.target} ${g.unit} (${Math.round((g.progress / g.target) * 100)}%)`)); }

    // ---- notes aur idea box (tag aur search ke saath)
    v.append(el('h3', {}, 'Notes aur Ideas'));
    const nText = el('input', { placeholder: 'Likho... #tag laga sakte ho', id: 'noteText' });
    const nKind = el('select', { id: 'noteKind' }, opt('note', '📝 Note'), opt('idea', '💡 Idea'));
    const nFind = el('input', { placeholder: 'Dhoondho (shabd ya #tag)', id: 'noteFind' });
    const nList = el('div', { id: 'noteList' });
    const paintNotes = (items) => {
      nList.replaceChildren();
      for (const n of items) {
        const card = el('div', { class: 'card' }, `#${n.id} ${n.pinned ? '📌' : n.kind === 'idea' ? '💡' : '📝'} ${n.text}${n.tags ? ' ' + n.tags.split(' ').map((t) => '#' + t).join(' ') : ''}`);
        const edit = () => {
          const box = el('input', { value: n.text + (n.tags ? ' ' + n.tags.split(' ').map((t) => '#' + t).join(' ') : ''), class: 'noteEdit' });
          card.replaceChildren(box, el('div', { class: 'row' },
            el('button', { class: 'go', onclick: () => post('/life/note/' + n.id + '/edit', { text: box.value }) }, 'Badlav save'),
            el('button', { onclick: () => paintNotes(items) }, 'Raho')));
        };
        card.append(el('div', { class: 'row' },
          el('button', { class: 'pinBtn', onclick: () => post('/life/note/' + n.id + '/pin', { on: !n.pinned }) }, n.pinned ? 'Unpin' : 'Pin'),
          el('button', { class: 'editBtn', onclick: edit }, 'Badlo'),
          el('button', { class: 'no', onclick: () => { if (confirm('Ye note hata doon?')) post('/life/note/' + n.id + '/delete', {}); } }, 'Hatao')));
        nList.append(card);
      }
      if (!items.length) nList.append(el('p', { class: 'dim' }, 'Kuch nahi mila.'));
    };
    const findNotes = async () => {
      const q = nFind.value.trim();
      const qs = q.startsWith('#') ? 'tag=' + encodeURIComponent(q.slice(1)) : 'q=' + encodeURIComponent(q);
      const r = await (await api('/life/notes?' + qs)).json();
      if (r.error) { msg.textContent = r.error; return; }
      paintNotes(r.items);
    };
    nFind.addEventListener('keydown', (e) => { if (e.key === 'Enter') findNotes(); });
    paintNotes(d.notes);
    v.append(nText, nKind, el('div', { class: 'row' }, el('button', { class: 'go', onclick: () => post('/life/note', { text: nText.value, kind: nKind.value }) }, 'Save')),
      nFind, el('div', { class: 'row' }, el('button', { onclick: findNotes }, 'Dhoondho')), nList);

    // ---- "N din pehle" yaad dilao
    v.append(el('h3', {}, 'Din pehle yaad dilao'));
    const bText = el('input', { placeholder: 'Kya? (jaise: Bijli bill)', id: 'beforeText' });
    const bOff = el('select', { id: 'beforeOff' }, opt('1', '1 din pehle'), opt('2', '2 din pehle'), opt('3', '3 din pehle'), opt('7', '7 din pehle'), opt('2,0', '2 din pehle + usi din'), opt('1,0', '1 din pehle + usi din'), opt('0', 'Usi din'));
    const bRep = el('select', { id: 'beforeRep' }, opt('once', 'Ek baar'), opt('monthly', 'Har mahine (isi tareekh ko)'), opt('yearly', 'Har saal'));
    const bDate = el('input', { type: 'date', id: 'beforeDate' }), bTime = el('input', { type: 'time', value: '09:00', id: 'beforeTime' });
    let editingId = 0;
    const bSave = el('button', { class: 'go', id: 'beforeSave', onclick: () => {
      const body = { text: bText.value, offsets: bOff.value, repeat: bRep.value, date: bDate.value, time: bTime.value };
      post(editingId ? '/life/before/' + editingId + '/edit' : '/life/before', body);
    } }, 'Reminder lagao');
    const bCancel = el('button', { onclick: () => { editingId = 0; bText.value = ''; bSave.textContent = 'Reminder lagao'; bCancel.hidden = true; } }, 'Badlav raho'); bCancel.hidden = true;
    const startEdit = (x) => {
      editingId = x.id; bText.value = x.text;
      if (![...bOff.options].some((o) => o.value === x.form.offsets)) bOff.append(opt(x.form.offsets, x.form.offsets + ' din pehle'));
      bOff.value = x.form.offsets; bRep.value = x.form.repeat; bDate.value = x.form.date; bTime.value = x.form.time;
      bSave.textContent = 'Badlav save (#' + x.id + ')'; bCancel.hidden = false; bText.focus();
    };
    v.append(bText, bOff, bRep, bDate, bTime,
      el('div', { class: 'row' }, bSave, bCancel),
      ...(d.datedItems.length ? d.datedItems.map((x) => el('div', { class: 'card' }, `#${x.id} ${x.text} - ${x.when}`,
        el('div', { class: 'row' }, el('button', { class: 'editBtn', onclick: () => startEdit(x) }, 'Badlo'), el('button', { class: 'no', onclick: () => { if (confirm('Ye reminder band karoon?')) post('/life/before/' + x.id + '/delete', {}); } }, 'Hatao')))) : [el('p', { class: 'dim' }, 'Koi "din pehle" reminder nahi.')]));

    v.append(el('h3', {}, 'Udhaar'), el('div', { class: 'card' }, d.ledger));
    for (const l of d.ledgerItems) v.append(delRow(`#${l.id} ${l.who} ${l.amount > 0 ? '+' : '-'}${rs(Math.abs(l.amount))}${l.note ? ' (' + l.note + ')' : ''}`, '/life/ledger/' + l.id + '/delete', 'Udhaar ki ye entry hata doon?'));
    if (d.diary.length) {
      v.append(el('h3', {}, 'Diary (naye)'));
      for (const j of d.diary) v.append(delRow(`#${j.id} ${j.day}${j.mood ? ' (mood ' + j.mood + '/5)' : ''}: ${j.text}`, '/life/journal/' + j.id + '/delete', 'Ye diary entry hata doon?'));
    }
    if (d.people.length) {
      v.append(el('h3', {}, 'Log'));
      for (const p of d.people) v.append(delRow(`${p.name}${p.relation ? ' (' + p.relation + ')' : ''}`, '/life/person/' + p.id + '/delete', p.name + ' ko hata doon?'));
    }
    v.append(el('h3', {}, 'Lists'), el('div', { class: 'card' }, d.lists));
    if (d.cardsDue) v.append(el('p', { class: 'dim' }, `Flashcards due: ${d.cardsDue} (Telegram par /review)`));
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
    const codeBox = el('p', { class: 'msg' });
    v.append(el('div', { class: 'row' }, el('button', { class: 'go', onclick: async () => { const r = await send('/pair/new', 'POST', {}); codeBox.textContent = `Naya code: ${r.code} (10 minute, ek baar). Server: ${r.server}`; } }, 'Naya device code'), el('button', { onclick: () => { localStorage.removeItem(KEY); show(); } }, 'Is browser se logout')), codeBox);
  },
  Backup: async (v) => {
    const msg = el('p', { class: 'msg' });
    v.append(el('p', { class: 'dim' }, 'Backup mein yaadein, reminders, watchlist, rules, holidays, meetings, tasks, habits, diary, kharche, logon, lists, goals aur kuch settings hain. Koi secret ya Google token nahi. Har Sunday 03:30 par Telegram par bhi aata hai.'));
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
  const v = $('view'); v.className = name === 'Chat' ? 'chat' : ''; v.replaceChildren(el('p', { class: 'dim' }, 'Load ho raha hai...'));
  for (const b of $('tabs').children) b.classList.toggle('on', b.textContent === name);
  const out = el('div');
  try { await TABS[name](out); } catch (e) { out.append(el('p', { class: 'err' }, String(e.message || e))); }
  v.replaceChildren(out);
}
function show() {
  const on = !!token();
  $('login').hidden = on; $('app').hidden = !on;
  if (on && !$('tabs').children.length) { for (const n of Object.keys(TABS)) $('tabs').append(el('button', { onclick: () => openTab(n) }, n)); }
  if (on) openTab('Chat');
}
$('pairBtn').addEventListener('click', async () => {
  const res = await fetch('/app/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('code').value, name: 'Dashboard' }) });
  const j = await res.json().catch(() => ({}));
  if (j.token) { localStorage.setItem(KEY, j.token); show(); } else { $('loginMsg').className = 'msg err'; $('loginMsg').textContent = j.error || 'Nahi jud paya.'; }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => undefined);
show();
