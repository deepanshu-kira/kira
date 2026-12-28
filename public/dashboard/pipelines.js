'use strict';
// Jobs + Shorts tabs (v5.16). Loaded before dash.js; runs only when a tab is opened, so it can use dash.js helpers (el, card, btn, field, toast, getJson, send ...).
// Same safety rule as dash.js: job text comes from web scrapers, so it goes in with textContent / .value only, never as markup. Links are opened only if they start with https://.

const plBusy = (button, fn) => async () => {
  button.disabled = true;
  const old = [...button.childNodes]; button.replaceChildren('Ruko...');
  try { await fn(); } catch (e) { toast(String((e && e.message) || e), 'bad'); }
  button.replaceChildren(...old); button.disabled = false;
};
const plButton = (label, fn, cls = '', ic) => { const b = btn(label, null, cls, ic); b.addEventListener('click', plBusy(b, fn)); return b; };
const plPost = async (path, body) => { const r = await send(path, 'POST', body); if (r.error) throw new Error(r.error); return r; };
const plSelect = (pairs, value, label) => { const s = el('select', { 'aria-label': label }, pairs.map(([v, t]) => el('option', { value: v }, t))); s.value = value; return s; };
const plSafeUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');

// ================================================================= JOBS
const JOB_STATUS = [['new', 'Naya'], ['queued', 'Queue mein'], ['applied', 'Applied'], ['replied', 'Jawab aaya'], ['interview', 'Interview'], ['offer', 'Offer'], ['rejected', 'Reject'], ['ignored', 'Chhoda']];
const JOB_LABEL = Object.fromEntries(JOB_STATUS);
const jobsState = { status: 'new', min: 0, q: '', applyMin: 60, opened: 0, queue: [], plat: null };

function jobPill(status) {
  const good = status === 'interview' || status === 'offer', bad = status === 'rejected';
  return el('span', { class: 'pill ' + (good ? 'ok' : bad ? 'bad' : '') }, JOB_LABEL[status] || status);
}

async function jobsTab(v) {
  const qs = new URLSearchParams({ status: jobsState.status, min: String(jobsState.min || 0), q: jobsState.q || '', limit: '80' });
  const [d, pv, auto, plat] = await Promise.all([getJson('/jobs?' + qs), getJson('/jobs/profile'), getJson('/jobs/auto-apply'), getJson('/jobs/platforms')]);
  jobsState.plat = plat.error ? null : plat;
  if (d.error) return v.append(card('briefcase', 'Jobs', el('p', { class: 'dim' }, d.error)));
  const c = d.counts || {};
  const refresh = () => openTab('Jobs', true);

  // Resume first while the profile is not ready: the finder cannot search until it knows roles, cities, skills and experience.
  const profileCardNode = pv.error ? null : profileCard(pv, refresh);
  if (profileCardNode && !pv.ready) v.append(profileCardNode);

  // ---- tracker numbers
  v.append(card('briefcase', 'Job tracker', [
    el('div', { class: 'row' }, JOB_STATUS.map(([k, label]) => el('button', { type: 'button', class: 'pill' + (jobsState.status === k ? ' ok' : ''), onclick: () => { jobsState.status = k; refresh(); } }, `${label}: ${c[k] || 0}`))),
    el('p', { class: 'dim' }, 'Job finder roz 2 baar chalta hai (7:30 subah, 7 shaam). Auto Apply chalu ho to naya acha job milte hi apply ho jata hai. Naye acche jobs Telegram par aate hain, aur applied jobs par company ka mail aaye to KIRA status khud badal ke bata deti hai.'),
    el('div', { class: 'row' }, plButton('Abhi dhoondo', async () => {
      const r = await plPost('/jobs/find', {});
      toast(r.message, r.ok ? undefined : 'bad');
    }, 'pri', 'zap')),
  ], null, 'hl'));

  // ---- auto apply (v5.17): one switch. When it is on, the job finder applies to every good new job the moment it finds it.
  if (!auto.error) v.append(autoApplyCard(auto, refresh));
  if (!plat.error) v.append(loginCard(plat, refresh));
  if (!auto.error && !plat.error) v.append(await autoRulesCard(auto, plat, refresh));
  const stats = await jobStatsCard(); if (stats) v.append(stats);

  // ---- one-click apply
  const minInput = plSelect([['80', '80%+ (sabse acche)'], ['70', '70%+'], ['60', '60%+'], ['50', '50%+'], ['40', '40%+']], String(jobsState.applyMin), 'Kam se kam match');
  minInput.addEventListener('change', () => { jobsState.applyMin = Number(minInput.value); });
  const queueBox = el('div', { class: 'stack' });
  const paintQueue = (queue) => {
    jobsState.queue = queue;
    queueBox.replaceChildren();
    if (!queue.length) return;
    const withLink = queue.filter((j) => plSafeUrl(j.apply_link));
    const status = el('span', { class: 'dim' }, `${jobsState.opened}/${withLink.length} link khule`);
    const openNext = btn('Agle 5 links kholo', () => {
      const next = withLink.slice(jobsState.opened, jobsState.opened + 5);
      if (!next.length) { toast('Saare links khul chuke'); return; }
      for (const j of next) window.open(plSafeUrl(j.apply_link), '_blank', 'noopener');
      jobsState.opened += next.length;
      status.textContent = `${jobsState.opened}/${withLink.length} link khule`;
      if (jobsState.opened < withLink.length && next.length < 5) toast('Browser ne popup roka: address bar mein "popups allow" karo', 'bad');
    }, 'pri', 'external');
    const done = plButton('Sab applied mark karo', async () => {
      const r = await plPost('/jobs/mark', { ids: queue.map((j) => j.id), status: 'applied' });
      toast(`${r.changed} job applied mark ho gaye`);
      jobsState.opened = 0; jobsState.queue = []; jobsState.status = 'applied'; refresh();
    }, '', 'check');
    queueBox.append(
      el('div', { class: 'lbl' }, `${queue.length} job queue mein`),
      el('p', { class: 'dim' }, 'Har link naye tab mein khulta hai. Login ya captcha wali site par apply aapko khud karna hota hai (KIRA aapki jagah login nahi kar sakti). Sab ho jaye to "Sab applied mark karo" dabao.'),
      el('div', { class: 'row' }, openNext, done, status),
      el('div', { class: 'list' }, queue.map((j) => jobRow(j, refresh, true))));
  };
  v.append(card('zap', 'Ek click mein apply', [
    el('p', { class: 'dim' }, 'Sabse acche naye jobs ek saath queue ho jate hain, phir saare apply links batch mein khulte hain.'),
    field('Kam se kam match', minInput),
    el('div', { class: 'row' }, plButton('Sab acche jobs apply queue karo', async () => {
      const r = await plPost('/jobs/apply-all', { min_match: jobsState.applyMin, limit: 25 });
      jobsState.opened = 0;
      if (!r.queue.length) toast(`${jobsState.applyMin}%+ ka koi naya job nahi mila`, 'bad');
      paintQueue(r.queue);
    }, 'pri', 'zap')),
    queueBox,
  ]));
  if (jobsState.queue.length) paintQueue(jobsState.queue);

  if (profileCardNode && pv.ready) v.append(profileCardNode);

  // ---- filters + list
  const statusSel = plSelect([...JOB_STATUS, ['active', 'Apply ho chuke (sab)'], ['all', 'Sab']], jobsState.status, 'Status');
  const minSel = plSelect([['0', 'Koi bhi match'], ['40', '40%+'], ['60', '60%+'], ['80', '80%+']], String(jobsState.min || 0), 'Match');
  const q = el('input', { placeholder: 'Title ya company dhoondo', value: jobsState.q, 'aria-label': 'Search' });
  const apply = () => { jobsState.status = statusSel.value; jobsState.min = Number(minSel.value); jobsState.q = q.value.trim(); refresh(); };
  statusSel.addEventListener('change', apply); minSel.addEventListener('change', apply);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); });
  v.append(card('search', 'Jobs', [
    el('div', { class: 'two' }, field('Status', statusSel), field('Match', minSel)), field('Dhoondo', q),
    d.jobs.length ? el('div', { class: 'list' }, d.jobs.map((j) => jobRow(j, refresh, false)))
      : empty('briefcase', 'Is filter mein koi job nahi', 'Naye jobs finder ke agle run ke baad aayenge. GitHub > Actions > "Job finder" se abhi bhi chala sakte ho.'),
  ]));
}

// The last auto apply run: what was applied, what is left for Boss to do by hand, and why a run did not happen. While a pressed run is going, the card checks again every 20 s.
function autoResultBlock(a) {
  const r = a.last;
  const when = r ? new Date(r.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const tag = { applied: ['ok', 'Apply ho gaya'], manual: ['', 'Khud apply karo'], error: ['bad', 'Check karo'] };
  return el('div', { class: 'stack', 'data-auto-result': a.running ? 'running' : '' },
    el('div', { class: 'lbl' }, 'Pichhla auto apply result'),
    a.running ? el('div', { class: 'row' }, el('span', { class: 'pill' }, el('i', { class: 'dot' }), 'Chal raha hai: 10-25 minute lagte hain, result yahin aayega')) : null,
    r ? el('div', { class: 'stack' },
      el('div', { class: 'row' },
        el('span', { class: 'pill ok' }, `${r.applied} apply hue`),
        r.manual ? el('span', { class: 'pill' }, `${r.manual} khud karne hain`) : null,
        r.error ? el('span', { class: 'pill bad' }, `${r.error} mein gadbad`) : null,
        el('span', { class: 'faint' }, when)),
      r.reason && !r.items.length ? el('p', { class: 'dim' }, r.reason) : null,
      r.items.length ? el('div', { class: 'list' }, r.items.map((i) =>
        el('div', { class: 'li' },
          el('span', { class: 'pill ' + tag[i.outcome][0] }, tag[i.outcome][1]),
          el('div', { class: 'body grow' }, el('b', {}, i.company), el('div', { class: 'faint' }, `${i.title} · ${i.match}%${i.note ? ' · ' + i.note : ''}`))))) : null,
      !r.items.length && !r.reason ? el('p', { class: 'dim' }, 'Is run mein koi naya job nahi mila jo match aur form dono par khara utre.') : null)
      : el('p', { class: 'faint' }, 'Abhi tak koi run nahi hua. "Auto apply abhi chalao" dabao.'));
}

function autoApplyCard(a, refresh) {
  const save = async (patch) => { const r = await plPost('/jobs/auto-apply', patch); return r; };
  const toggle = el('button', { class: 'switch' + (a.enabled ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(!!a.enabled), 'aria-label': 'Auto apply' });
  toggle.addEventListener('click', async () => {
    const next = !toggle.classList.contains('on');
    toggle.disabled = true;
    try {
      const r = await save({ enabled: next });
      toggle.classList.toggle('on', r.enabled); toggle.setAttribute('aria-checked', String(r.enabled));
      toast(r.enabled ? 'Auto apply CHALU: ab naya acha job milte hi apply ho jayega' : 'Auto apply band');
      if (r.enabled && !r.ready) toast('Pehle bharo: ' + r.missing.join(', ') + ' (neeche Profile mein)', 'bad');
      refresh();
    } catch (e) { toast(String((e && e.message) || e), 'bad'); }
    toggle.disabled = false;
  });
  const min = plSelect([['90', '90%+'], ['80', '80%+'], ['70', '70%+'], ['60', '60%+'], ['50', '50%+']], String(a.min), 'Kam se kam match');
  const limit = plSelect([['5', '5 roz'], ['10', '10 roz'], ['15', '15 roz'], ['25', '25 roz'], ['50', '50 roz']], String(a.limit), 'Roz ke max apply');
  if (![...min.options].some((o) => o.value === String(a.min))) min.append(el('option', { value: String(a.min) }, a.min + '%+')), min.value = String(a.min);
  if (![...limit.options].some((o) => o.value === String(a.limit))) limit.append(el('option', { value: String(a.limit) }, a.limit + ' roz')), limit.value = String(a.limit);
  const sess = a.sessions || [];
  const loginBox = el('div', { class: 'stack' },
    el('div', { class: 'lbl' }, 'Login wali sites (ek baar login, phir auto apply)'),
    sess.length ? el('div', { class: 'row' }, sess.map((x) => plButton(`${x.label} connected: hatao`, async () => { await plPost('/jobs/sessions/delete', { site: x.site }); toast(`${x.label} ka login hata diya`); refresh(); }, 'sm'))) : el('p', { class: 'faint' }, 'Abhi koi site connected nahi.'),
    el('p', { class: 'dim' }, a.can_store_sessions
      ? 'Neeche "Login kahan chahiye" mein apni site ka "login karo" button dabao (phone ki KIRA app mein). Site ke apne page par normal login; password KIRA ko nahi jata.'
      : 'Login save karne ke liye Worker mein TOKEN_ENC_KEY secret set karo (32 random bytes, base64). Uske bina KIRA login session store nahi karti.'));
  if (a.running) setTimeout(() => { if (box && box.isConnected) refresh(); }, 20000);
  const box = card('zap', 'Auto Apply', [
    el('div', { class: 'setrow' }, el('div', { class: 't' }, el('b', {}, 'Khud apply karo'), el('span', {}, 'Job finder jaise hi naya acha job dhoondhta hai, usi waqt apply kar deta hai. Purane bache jobs bhi.')), toggle),
    el('div', { class: 'two' }, field('Kam se kam match', min), field('Roz ke max apply', limit)),
    el('div', { class: 'row' },
      plButton('Settings save karo', async () => { await save({ min: Number(min.value), limit: Number(limit.value) }); toast('Auto apply settings save ho gayi'); refresh(); }, '', 'check'),
      plButton(a.running ? 'Auto apply chal raha hai...' : 'Auto apply abhi chalao', async () => {
        if (a.running) { toast('Chal raha hai. Result aate hi yahin dikhega aur Telegram par aayega.'); return; }
        if (!(await confirmDialog('Auto apply abhi chalayein?', `${a.min}%+ match ke jobs par aaj ${Math.max(0, a.limit - a.applied_today)} tak apply honge${a.enabled ? '' : ' (switch band hai, sirf is baar chalega)'}.`, 'Haan, chalao', false))) return;
        try { const r = await plPost('/jobs/auto-apply/run', {}); toast(r.message, r.ok ? undefined : 'bad'); } catch (e) { toast(String((e && e.message) || e), 'bad'); }
        refresh();
      }, 'pri', 'zap'),
      el('span', { class: 'pill ' + (a.ready ? 'ok' : 'bad') }, el('i', { class: 'dot' }), a.ready ? 'Resume aur details taiyaar' : 'Baaki: ' + a.missing.join(', '))),
    autoResultBlock(a),
    loginBox,
    el('p', { class: 'dim' }, `Aaj (24 ghante) ${a.applied_today}/${a.limit} apply hue. Company forms (Greenhouse, Lever) par seedha, aur connected login wali sites par ek-click Apply wale jobs par chalta hai; captcha ya extra sawal wala form "Queue mein" chala jata hai aur aapko khud apply karna hota hai.`),
  ], null, a.enabled ? 'hl' : '');
  return box;
}

function jobRow(j, refresh, compact) {
  const url = plSafeUrl(j.apply_link);
  const sel = plSelect(JOB_STATUS, j.status, 'Status badlo');
  sel.addEventListener('change', async () => {
    try { await plPost(`/jobs/${j.id}/status`, { status: sel.value }); toast(`${j.company}: ${JOB_LABEL[sel.value]}`); refresh(); } catch (e) { toast(String(e.message || e), 'bad'); sel.value = j.status; }
  });
  const route = jobsState.plat ? jobRoute(j, jobsState.plat) : null;
  const panel = jobDetailPanel(j, route, refresh);
  return el('div', { class: 'li', style: 'flex-wrap:wrap' },
    el('div', { class: 'body grow' },
      el('b', {}, j.title), el('div', { class: 'dim' }, [j.company, j.location, j.salary].filter(Boolean).join(' · ')),
      route ? el('span', { class: 'pill ' + (ROUTE_CLS[route.mode] || '') }, route.label) : null,
      el('div', { class: 'faint' }, `${j.match_pct}% match · ${j.source || 'job site'}${j.skills ? ' · ' + j.skills : ''}${j.note ? ' · ' + j.note : ''}`)),
    jobPill(j.status),
    url ? el('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Apply') : el('span', { class: 'faint' }, 'link nahi'),
    j.status === 'new' || j.status === 'queued' ? plButton('Mark as applied', async () => { await plPost(`/jobs/${j.id}/status`, { status: 'applied' }); toast(`${j.company}: Applied`); refresh(); }, 'sm') : null,
    compact ? null : sel,
    el('button', { type: 'button', class: 'pill', onclick: () => { panel.hidden = !panel.hidden; } }, 'Details'),
    el('div', { style: 'flex:1 1 100%' }, panel));
}

// ================================================================= SHORTS
const VOICE_NAMES = { Puck: 'Puck: chulbula (mard)', Charon: 'Charon: kahani wala (mard)', Achird: 'Achird: dostana (mard)', Kore: 'Kore: saaf (aurat)', Sulafat: 'Sulafat: narm (aurat)', Aoede: 'Aoede: halki (aurat)' };
const VOICE_LABELS = { voice: 'Awaaz', story_voice: 'Kahani ki awaaz', speed: 'Speed', story_speed: 'Kahani ki speed', pitch: 'Pitch (minus = bhaari, plus = patli)', pause: 'Line ke andar sabse lamba pause' };
const voiceText = (k, v) => k === 'pitch' ? `${v > 0 ? '+' : ''}${v} semitone` : k === 'pause' ? `${v} sec` : `${Number(v).toFixed(2)}x`;

/** Voice settings card: kind = 'reel' (Instagram tab) or 'short' (Shorts tab). */
function voiceCard(kind) {
  const body = el('div', { class: 'stack' });
  const draw = (d) => {
    if (d.error) return body.replaceChildren(el('p', { class: 'dim' }, d.error));
    const inputs = {};
    const rows = Object.keys(d.defaults).map((k) => {
      const r = d.ranges[k];
      if (!r) {
        inputs[k] = el('select', { 'aria-label': VOICE_LABELS[k] }, d.voices.map((x) => el('option', { value: x }, VOICE_NAMES[x] || x)));
        inputs[k].value = d.values[k];
        return field(VOICE_LABELS[k], inputs[k]);
      }
      const input = el('input', { type: 'range', min: r.min, max: r.max, step: k === 'pitch' ? '0.5' : '0.01', 'aria-label': VOICE_LABELS[k] });
      input.value = d.values[k];
      const out = el('span', { class: 'faint' }, voiceText(k, d.values[k]));
      input.addEventListener('input', () => { out.textContent = voiceText(k, Number(input.value)); });
      inputs[k] = input;
      return field(VOICE_LABELS[k], el('div', { class: 'stack' }, input, out));
    });
    const save = async (body_) => {
      const r = await send('/voice', 'POST', body_);
      if (r.error) return toast(r.error, 'bad');
      toast(body_.reset ? 'Default voice wapas.' : 'Voice save ho gayi.'); draw(r);
    };
    body.replaceChildren(
      el('p', { class: 'dim' }, (kind === 'reel' ? 'Agli nayi reel (button wali aur autopilot wali) isi voice se banegi.' : 'Agla naya Short isi voice se banega.') + ' Pehle se bani video nahi badlegi.'),
      ...rows,
      el('div', { class: 'row' }, [
        btn('Save karo', () => save({ for: kind, values: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, d.ranges[k] ? Number(i.value) : i.value])) }), 'pri', 'check'),
        btn('Default par lao', () => save({ for: kind, reset: true }), 'ghost', 'refresh'),
      ]),
    );
  };
  getJson('/voice?for=' + kind).then(draw, () => draw({ error: 'Voice settings load nahi hui.' }));
  return card('mic', kind === 'reel' ? 'Reel ki voice' : 'Short ki voice', body);
}

async function shortsTab(v) {
  const d = await getJson('/shorts');
  if (d.error) return v.append(card('video', 'Roz ka Short', el('p', { class: 'dim' }, d.error)));
  const done = d.done;
  let g = null; try { g = await getJson('/growth'); } catch { g = null; }
  const yt = g && g.report && g.report.yt && g.report.yt.stats;
  // next public time, from the IST slots
  const ist = new Date(Date.now() + 5.5 * 3600000), nowMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const slots = (d.slots || ['13:00', '19:00']).slice().sort();
  const mins = slots.map((s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)));
  const at = mins.findIndex((m) => m > nowMin), wait = (at < 0 ? mins[0] + 1440 : mins[at]) - nowMin;
  const box = { aaj: el('div', { class: 'stack' }), queue: el('div', { class: 'stack' }), ideas: el('div', { class: 'stack' }), history: el('div', { class: 'stack' }) };
  const seg = el('div', { class: 'seg ig-seg', role: 'tablist', 'aria-label': 'Shorts sections' });
  const show = (k) => {
    if (!box[k]) k = 'aaj';
    store.set('sh_sec', k);
    for (const b of seg.children) { const on = b.dataset.v === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    for (const [key, node] of Object.entries(box)) node.hidden = key !== k;
  };
  for (const [k, label] of [['aaj', 'Aaj'], ['queue', `Queue (${(d.queue || []).length})`], ['ideas', `Ideas (${d.ideas.length})`], ['history', 'History']]) seg.append(el('button', { type: 'button', role: 'tab', 'data-v': k, onclick: () => show(k) }, label));
  v.append(gTiles([
    ['Agla public', slots[at < 0 ? 0 : at], `${Math.floor(wait / 60)} ghante ${wait % 60} min mein`],
    ['Taiyaar Short', String((d.queue || []).length), (d.queue || []).length ? 'queue mein' : 'queue khali'],
    ['7 din mein public', yt ? gNum(yt.week) : '-', d.streak ? `${d.streak} din lagataar` : ''],
    ['Median views', yt ? gNum(yt.median) : '-', yt ? 'aakhri jaanch se' : 'Analysis mein jaancho'],
  ]), seg, box.aaj, box.queue, box.ideas, box.history);
  const url = done && /^[\w-]{6,20}$/.test(done.video_id) ? 'https://youtu.be/' + done.video_id : '';
  box.aaj.append(card('video', 'Aaj ka Short', [
    el('div', { class: 'row' },
      el('span', { class: 'pill ' + (done ? 'ok' : '') }, el('i', { class: 'dot' }), done ? 'Ban gaya' : 'Abhi nahi bana'),
      el('span', { class: 'pill' }, 'Theme: ' + d.theme), d.streak ? el('span', { class: 'pill' }, `Lagataar ${d.streak} din`) : null),
    done && done.privacy !== 'public' ? el('div', { class: 'stack' }, el('b', {}, done.title), el('div', { class: 'dim' }, done.topic),
      done.privacy && done.privacy !== 'public' ? el('p', { class: 'dim' }, `Privacy: ${done.privacy}`) : null,
      url ? el('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'YouTube par dekho') : null)
      : el('p', { class: 'dim' }, done ? 'Public ho chuka hai: neeche "Posted" mein dekho.' : 'Roz 2 Shorts: 1 PM aur 7 PM IST. 30 min pehle Telegram par approval aata hai, jawab na do to apne-aap public.'),
    el('div', { class: 'row' }, plButton('YouTube Short abhi banao', async () => {
    if (done && !(await confirmDialog('Doosra Short?', 'Aaj ka Short ban chuka hai. Ek aur banayein?', 'Haan, banao', false))) return;
    const r = await plPost('/shorts/run', { force: true });
    toast(r.message, r.ok ? '' : 'bad');
  }, 'pri', 'zap'), plButton('Trending Short (extra)', async () => {
    const r = await plPost('/shorts/run', { trending: true });
    toast(r.message, r.ok ? '' : 'bad');
  }, '', 'trending')),
  el('p', { class: 'dim' }, 'Pehla button hamesha ek NAYA Short banata hai (idea queue ka agla idea, nahi to aaj ka theme); aage ke liye bane Short ko haath nahi lagata. "Trending Short": abhi superhero duniya mein jo trend kar raha hai us par EXTRA Short, kabhi bhi, kitne bhi; roz ke Short mein nahi ginta. Banne ke baad pehle review ke liye aayegi.'),
], null, 'hl'));

  // ---- Shorts made in advance: finished, waiting for their upload (two per day, the first goes out next)
  const queue = d.queue || [];
  const slot = (i) => (queue[i].day === d.today ? 'Aaj' : queue[i].day.slice(5));
  box.queue.append(card('archive', `Aage ke liye taiyaar (${queue.length})`, [
    queue.length ? el('div', { class: 'list' }, queue.map((q, i) =>
      el('div', { class: 'li' },
        el('span', { class: 'pill' + (i === 0 ? ' ok' : '') }, slot(i)),
        el('div', { class: 'body grow' }, el('b', {}, q.title || q.topic),
          el('div', { class: 'faint' }, [q.theme, q.parts_total > 1 ? `Part ${q.part}/${q.parts_total}` : '', q.seconds ? `${Math.round(q.seconds)} sec` : '', typeof q.quality === 'number' ? `quality ${q.quality}` : ''].filter(Boolean).join(' · ')))))
    ) : empty('archive', 'Abhi koi Short pehle se bana nahi', 'Subah 2 aur dopahar 2 baje apne-aap ban jate hain, ya neeche button se banao.'),
    el('p', { class: 'dim' }, 'Yeh bane-banaye Short hain: roz 1 PM aur 7 PM par public hote hain. "Abhi banao" dabane par yeh nahi use hote, hamesha naya Short banta hai.'),
    d.can_trigger ? el('div', { class: 'row' },
      plButton('Aage ke liye banao', async () => { const r = await plPost('/shorts/run', { prepare: true }); toast(r.message, r.ok ? '' : 'bad'); }, '', 'plus'),
      queue.length ? plButton('Queue wala abhi upload karo', async () => {
        if (!(await confirmDialog('Queue wala Short upload karein?', queue[0].title || '', 'Haan, upload karo', false))) return;
        const r = await plPost('/shorts/run', { post_queued: true, force: !!done }); toast(r.message, r.ok ? '' : 'bad');
      }, 'ghost', 'zap') : null) : null,
  ]));

  for (const r of (d.list || []).filter((x) => x.privacy === 'private' && !x.dry_run && x.video_id)) {
    const act = (a) => async () => {
      if (a === 'ok' && !(await confirmDialog('Public karein?', r.title, 'Haan, public karo', false))) return;
      toast((await plPost(`/shorts/${r.id}/review/${a}`, {})).message); if (a !== 'redo') openTab('Shorts', true);
    };
    box.aaj.append(card('video', 'Review karo', [el('b', {}, r.title),
      el('a', { class: 'btn sm', href: 'https://youtu.be/' + encodeURIComponent(r.video_id), target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Video dekho'),
      el('div', { class: 'row' }, plButton('Public karo', act('ok'), 'pri', 'check'), plButton('Dobara banao', act('redo'), '', 'refresh'), plButton('Reject', act('no'), 'ghost', 'x'))]));
  }

  const posted = (d.list || []).filter((x) => x.privacy === 'public' && !x.dry_run && x.video_id);
  if (posted.length) box.history.append(card('check', `Posted (${posted.length})`, [el('div', { class: 'list' }, posted.map((r) =>
    el('div', { class: 'li' }, el('div', { class: 'body grow' }, el('b', {}, r.title), el('div', { class: 'faint' }, r.ist_day)),
      el('a', { class: 'btn sm', href: 'https://youtu.be/' + encodeURIComponent(r.video_id), target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Dekho'))))]));

  box.ideas.append(voiceCard('short'));

  // ---- your own idea: make it now, or save it in the queue (the daily Short takes the oldest queued idea first, then the weekday theme)
  const idea = el('textarea', { rows: '4', maxlength: '1500', placeholder: 'Apna idea likho: ek line ya poora paragraph.\nJaise: "Infinity Gauntlet ke 3 hidden details jo log miss karte hain, theory ke taur par"', 'aria-label': 'Short ka idea' });
  const day = plSelect([['', 'Aaj ka theme'], ...Object.entries(d.themes).map(([k, t]) => [k, `${k.toUpperCase()}: ${t}`])], '', 'Theme din');
  const second = async () => !done || await confirmDialog('Doosra Short?', 'Aaj ka Short pehle hi ban chuka hai. Yeh doosra Short bhi YouTube par jayega.', 'Haan, banao', false);
  const make = (dry) => async () => {
    if (!dry && !(await second())) return;
    const r = await plPost('/shorts/run', { idea: idea.value.trim(), day: day.value, dry_run: dry, force: !!done });
    toast(r.message);
  };
  const queueIdea = async () => {
    const r = await plPost('/shorts/ideas', { text: idea.value });
    toast(r.duplicate ? 'Yeh idea pehle se queue mein hai' : `Queue mein gaya (${r.ideas.length} idea)`); idea.value = ''; openTab('Shorts', true);
  };
  box.ideas.append(card('bulb', 'Apna idea do', d.can_trigger ? [
    el('p', { class: 'dim' }, 'Idea likhte hi KIRA usse brief, script, editor-pass aur 60 second ki jaanch se guzar ke Short banati hai. Khali chhodo to queue ka agla idea (nahi to aaj ka theme) use hota hai.'),
    field('Idea', idea), field('Theme (optional)', day),
    el('div', { class: 'row' }, plButton('Abhi banao', make(false), 'pri', 'zap'), plButton('Queue mein daalo', queueIdea, '', 'plus'), plButton('Test (upload nahi)', make(true), 'ghost', 'check')),
  ] : [
    el('p', { class: 'dim' }, 'Idea queue mein daal sakte ho: roz ka Short pehle queue ka idea lega. "Abhi banao" button tab chalega jab Worker mein GITHUB_TOKEN aur GITHUB_REPO set honge (docs/SHORTS.md).'),
    field('Idea', idea), el('div', { class: 'row' }, plButton('Queue mein daalo', queueIdea, 'pri', 'plus')),
  ]));

  box.ideas.append(card('archive', `Idea queue (${d.ideas.length})`, d.ideas.length ? el('div', { class: 'list' }, d.ideas.map((i, n) =>
    el('div', { class: 'li', style: 'flex-wrap:wrap' },
      el('div', { class: 'body grow', style: 'flex:1 1 14rem' }, el('b', {}, n === 0 ? `#${i.id} · agla Short` : `#${i.id}`), el('div', { class: 'dim', style: 'white-space:pre-wrap' }, i.text.length > 240 ? i.text.slice(0, 240) + '...' : i.text)),
      d.can_trigger ? plButton('Abhi banao', async () => {
        if (!(await second())) return;
        const r = await plPost('/shorts/run', { idea_id: i.id, force: !!done }); toast(r.message);
      }, 'sm', 'zap') : null,
      plButton('Hatao', async () => { await plPost(`/shorts/ideas/${i.id}/drop`, {}); openTab('Shorts', true); }, 'sm ghost', 'x'))))
    : empty('bulb', 'Queue khali hai', 'Ideas daalte jao: roz ka Short unhe ek-ek karke banayega. Queue khali ho to theme se banega.')));

  box.queue.append(card('calendar', 'Hafte ka plan', el('div', { class: 'list' }, Object.entries(d.themes).map(([k, t]) =>
    el('div', { class: 'li' }, el('b', { style: 'width:3rem' }, k.toUpperCase()), el('div', { class: 'body grow' }, t), k === dayKeyOf(d.today) ? el('span', { class: 'pill ok' }, 'Aaj') : null))),
    btn('Theme badalne ka tareeka', () => toast('GitHub repo mein shorts/config/weekly_plan.json edit karo'), 'sm ghost')));

  box.history.append(card('history', 'Pichhle Shorts', d.list.length ? el('div', { class: 'list' }, d.list.map((s) => {
    const u = /^[\w-]{6,20}$/.test(s.video_id) ? 'https://youtu.be/' + s.video_id : '';
    return el('div', { class: 'li' }, el('div', { class: 'body grow' }, el('b', {}, s.title), el('div', { class: 'faint' }, `${when(s.ts)} · ${s.theme || ''}${s.dry_run ? ' · dry run' : ''}${s.privacy && s.privacy !== 'public' && !s.dry_run ? ' · ' + s.privacy : ''}`)),
      u ? el('a', { class: 'btn sm', href: u, target: '_blank', rel: 'noopener noreferrer' }, icon('external')) : null);
  })) : empty('video', 'Abhi koi Short record nahi', 'Pehla Short banne ke baad yahan dikhega.')));
  show(store.get('sh_sec', 'aaj'));
}
function dayKeyOf(istDay) { return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(istDay + 'T12:00:00+05:30').getUTCDay()]; }

// ================================================================= RESUME + PROFILE
const PROFILE_FIELDS = [
  ['Search ke liye', [['roles', 'Roles', 'list'], ['locations', 'Shehar', 'list'], ['skills', 'Skills', 'list'], ['experience_years', 'Experience (saal)', 'number'], ['work_mode', 'Kaisa kaam', 'choice']]],
  ['Apply karte waqt kaam aane wale jawab', [['expected_ctc', 'Expected salary', 'text'], ['current_ctc', 'Abhi ki salary', 'text'], ['notice_period', 'Notice period', 'text']]],
  ['Aapki details', [['name', 'Naam', 'text'], ['headline', 'Ek line mein parichay', 'text'], ['email', 'Email', 'text'], ['phone', 'Phone', 'text'], ['linkedin', 'LinkedIn', 'text'], ['github', 'GitHub', 'text'], ['portfolio', 'Portfolio', 'text'], ['education', 'Padhai', 'text'], ['summary', 'Summary', 'text']]],
];
const WORK_LABEL = { onsite: 'Office se', hybrid: 'Hybrid', remote: 'Remote', any: 'Koi bhi' };
const plShow = (p, k) => (Array.isArray(p[k]) ? p[k].join(', ') : p[k] == null ? '' : String(p[k]));

const plReadFile = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onerror = () => reject(new Error('File padh nahi paayi.'));
  r.onload = () => resolve(String(r.result));
  if (/\.(txt|md)$/i.test(file.name) || file.type.startsWith('text/')) r.readAsText(file); else r.readAsDataURL(file);
});

function profileCard(pv, refresh) {
  const p = pv.profile, missing = new Map(pv.questions.map((q) => [q.key, q]));
  const must = pv.questions.filter((q) => q.required);
  const inputs = {};
  const inputFor = (key, kind) => {
    const q = missing.get(key);
    let i;
    if (kind === 'choice') { i = plSelect([['', '-'], ...Object.entries(WORK_LABEL)], p.work_mode || '', 'Kaisa kaam'); }
    else { i = el('input', { type: kind === 'number' ? 'number' : 'text', step: kind === 'number' ? '0.5' : null, min: kind === 'number' ? '0' : null, value: plShow(p, key), placeholder: (q && q.hint) || '' }); }
    inputs[key] = { node: i, start: plShow(p, key) };
    return i;
  };
  const fieldRow = ([key, label, kind]) => {
    const q = missing.get(key);
    return field(q ? `${label}${q.required ? ' (zaroori)' : ''}` : label, inputFor(key, kind));
  };
  const allFields = PROFILE_FIELDS.flatMap(([, fs]) => fs);
  const askNow = allFields.filter(([k]) => missing.has(k) && missing.get(k).required);
  const save = plButton('Save karo', async () => {
    const patch = {};
    for (const [k, { node, start }] of Object.entries(inputs)) if (node.value !== start) patch[k] = node.value;
    if (!Object.keys(patch).length) { toast('Kuch badla nahi'); return; }
    await plPost('/jobs/profile', patch); toast('Profile save ho gaya'); refresh();
  }, 'pri', 'check');

  const file = el('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,application/pdf', 'aria-label': 'Resume file' });
  const upload = plButton(pv.resume ? 'Naya resume upload karo' : 'Resume upload karo', async () => {
    const f = file.files && file.files[0];
    if (!f) { toast('Pehle resume file chuno', 'bad'); return; }
    if (f.size > 4_000_000) { toast('Resume 4 MB se chhota hona chahiye', 'bad'); return; }
    const raw = await plReadFile(f);
    const body = /\.(txt|md)$/i.test(f.name) || f.type.startsWith('text/') ? { name: f.name, text: raw } : { name: f.name, mime: f.type, b64: raw.slice(raw.indexOf(',') + 1) };
    const r = await plPost('/jobs/resume', body);
    toast(r.method === 'ai' ? 'Resume padh li. Details neeche dekho aur jo kam hai bharo.' : 'Resume ka text mil gaya (AI abhi busy tha, isliye kuch details khud bharni hongi).');
    refresh();
  }, 'pri', 'upload');

  const pasted = el('textarea', { rows: '5', placeholder: 'Ya resume ka text yahan paste karo', 'aria-label': 'Resume text' });
  const usePasted = plButton('Paste kiya text padho', async () => {
    if (pasted.value.trim().length < 80) { toast('Thoda aur text paste karo', 'bad'); return; }
    await plPost('/jobs/resume', { name: 'pasted-resume.txt', text: pasted.value }); toast('Padh liya'); refresh();
  }, 'sm', 'check');

  const status = pv.ready
    ? el('span', { class: 'pill ok' }, el('i', { class: 'dot' }), 'Job search ke liye profile taiyaar')
    : el('span', { class: 'pill bad' }, el('i', { class: 'dot' }), `${must.length} zaroori cheez baaki`);

  const ask = askNow.length ? el('div', { class: 'stack' },
    el('div', { class: 'lbl' }, 'KIRA ko resume mein yeh nahi mila. Yahan bhar do:'), el('div', { class: 'two' }, askNow.map(fieldRow))) : null;

  const rest = PROFILE_FIELDS.map(([title, fs]) => {
    const shown = fs.filter(([k]) => !askNow.some(([a]) => a === k));
    return shown.length ? el('div', { class: 'stack' }, el('div', { class: 'lbl' }, title), el('div', { class: 'two' }, shown.map(fieldRow))) : null;
  });

  const copies = ['expected_ctc', 'current_ctc', 'notice_period', 'email', 'phone', 'linkedin'].filter((k) => p[k]).map((k) =>
    el('button', { type: 'button', class: 'pill', onclick: () => copyText(String(p[k])) }, `${(allFields.find(([a]) => a === k) || [0, k])[1]}: ${p[k]}`));

  return card('upload', 'Resume aur profile', [
    el('div', { class: 'row' }, status, pv.resume ? el('span', { class: 'pill' }, `Resume: ${pv.resume.name || 'uploaded'}`) : null),
    el('p', { class: 'dim' }, 'Resume (PDF, DOCX ya TXT) upload karo. KIRA usse roles, shehar, skills aur experience nikaalti hai, aur job finder ab isi profile se dhoondhta hai. Jo resume mein nahi hota woh yahan se bhar sakte ho. Aapke bhare hue jawab naya resume dalne par bhi nahi badalte.'),
    el('div', { class: 'row' }, el('div', { class: 'grow' }, file), upload),
    el('details', {}, el('summary', { class: 'dim' }, 'Text paste karna chahte ho?'), pasted, usePasted),
    ask,
    el('details', { open: pv.ready ? null : '' }, el('summary', { class: 'dim' }, 'Poora profile dekho / badlo'), el('div', { class: 'stack' }, rest)),
    el('div', { class: 'row' }, save, pv.resume ? plButton('Resume hatao', async () => {
      if (!(await confirmDialog('Resume hatao?', 'Resume ka text mit jayega. Profile ki details rahengi.', 'Haan, hatao'))) return;
      await plPost('/jobs/resume/delete', {}); refresh();
    }, 'ghost sm', 'x') : null),
    copies.length ? el('div', { class: 'stack' }, el('div', { class: 'lbl' }, 'Apply form mein chahiye? Dabao, copy ho jayega'), el('div', { class: 'row' }, copies)) : null,
  ], null, pv.ready ? '' : 'hl');
}

// ================================================================= JOBS v5.21: login per site, auto apply rules, preview, stats, job details
// Client copy of the server's route logic (src/jobs/platforms.ts) so every job row can say what will happen to it.
function jobRoute(j, plat) {
  let host = ''; try { const u = new URL(j.apply_link); if (u.protocol === 'https:') host = u.hostname.toLowerCase(); } catch { /* no link */ }
  if (!j.apply_link) return { mode: 'none', label: 'Link nahi hai' };
  const list = (plat && plat.platforms) || [];
  const p = list.find((x) => x.hosts.some((h) => host === h || host.endsWith('.' + h))) || list.find((x) => String(j.source || '').toLowerCase().includes(x.key));
  if (!p) return { mode: 'manual', label: 'Khud apply karo' };
  if (p.mode === 'blocked') return { mode: 'blocked', label: p.label + ': khud apply', p };
  if ((plat.off || []).includes(p.key) && (p.mode === 'form' || p.mode === 'session')) return { mode: 'off', label: p.label + ': auto apply band', p };
  if (p.mode === 'form') return { mode: 'auto', label: 'Auto apply ho sakta hai', p };
  if (p.mode === 'session') return p.session && p.session.connected ? { mode: 'auto', label: `Auto apply (${p.label} login connected)`, p } : { mode: 'login-needed', label: `${p.label} login connect karo`, p };
  return { mode: 'manual', label: p.label + ': khud apply', p };
}
const ROUTE_CLS = { auto: 'ok', 'login-needed': 'bad', blocked: '', manual: '', off: '', none: '' };

// One card: for every job site, does it need a login, what can KIRA do, is the login saved, and how to connect it (paste cookies, no terminal).
function loginCard(plat, refresh) {
  const inApp = !!(window.KiraApp && window.KiraApp.siteLogin);
  // app ki login screen login ke baad yahi function bulati hai
  window.kiraSiteCookies = async (site, cookies) => {
    try { await plPost('/jobs/sessions/save', { site, cookies, confirm: true }); toast('Login connect ho gaya. Ab "Auto apply abhi chalao" dabao.'); refresh(); }
    catch (e) { toast(String((e && e.message) || e), 'bad'); }
  };
  const rows = plat.platforms.filter((p) => p.mode !== 'form');
  const box = el('div', { class: 'list' });
  const dayLeft = (t) => (t ? Math.max(0, Math.round((t - Date.now()) / 86_400_000)) : 0);
  for (const p of rows) {
    const s = p.session, on = !!(s && s.connected);
    const status = p.mode === 'blocked' ? el('span', { class: 'pill' }, 'Kabhi automate nahi') : p.mode === 'manual' ? el('span', { class: 'pill' }, 'Khud apply') : on ? el('span', { class: 'pill ok' }, el('i', { class: 'dot' }), 'Connected') : el('span', { class: 'pill bad' }, 'Login chahiye');
    const detail = [];
    if (on) {
      detail.push(`Save: ${ago(s.saved_at)} (${s.source === 'paste' ? 'cookies paste' : 'login_once.py'})`);
      if (s.expires_at) detail.push(`cookies ~${dayLeft(s.expires_at)} din chalenge (site pehle logout kar sakti hai)`);
      detail.push(s.verified_at ? `pichhli baar kaam kiya: ${ago(s.verified_at)}` : 'abhi tak auto apply mein test nahi hua');
    }
    if (p.waiting) detail.push(`${p.waiting} job intezaar mein`);
    const paste = el('textarea', { rows: '4', placeholder: 'Yahan cookies paste karo (Cookie-Editor > Export > JSON, ya "name=value; name2=value2")', 'aria-label': p.label + ' cookies', spellcheck: 'false', autocapitalize: 'off' });
    const pasteBox = el('div', { class: 'ig-edit', hidden: true }, [
      el('p', { class: 'dim' }, 'Aasaan tareeka: phone ki KIRA app mein "login karo" dabao. Neeche wala tareeka sirf computer ke liye backup hai.'),
      el('div', { class: 'steps' }, [
        el('div', { class: 'st' }, el('i', {}, '1'), el('span', {}, `Apne browser mein ${p.label} par login karo (password/OTP/captcha aapke).`)),
        el('div', { class: 'st' }, el('i', {}, '2'), el('span', {}, 'Cookie-Editor extension kholo > Export > JSON copy karo (ya DevTools > Network > koi request > Cookie header copy karo).')),
        el('div', { class: 'st' }, el('i', {}, '3'), el('span', {}, 'Neeche paste karke "Save" dabao. Sirf ' + p.label + ' ke cookies rakhe jate hain, baaki hat jate hain. Password KIRA ko kabhi nahi milta.')),
      ]),
      paste,
      el('div', { class: 'row' }, [
        plButton('Login save karo', async () => {
          if (!paste.value.trim()) throw new Error('Pehle cookies paste karo.');
          const r = await plPost('/jobs/sessions/save', { site: p.key, cookies: paste.value, confirm: true });
          paste.value = ''; toast(`${p.label} connected (${r.kept} cookies).`); refresh();
        }, 'pri', 'check'),
        p.loginUrl ? el('a', { class: 'btn sm', href: plSafeUrl(p.loginUrl), target: '_blank', rel: 'noopener noreferrer' }, icon('external'), p.label + ' kholo') : null,
      ]),
    ]);
    box.append(el('div', { class: 'li', style: 'flex-wrap:wrap' }, el('div', { class: 'body grow', style: 'flex:1 1 14rem' },
      el('div', { class: 'row' }, el('b', {}, p.label), status),
      el('div', { class: 'faint' }, p.note), detail.length ? el('div', { class: 'faint' }, detail.join(' · ')) : null,
      el('div', { class: 'row' }, [
        p.mode === 'session' && plat.can_store ? plButton(on ? 'Dobara login karo' : p.label + ' login karo', async () => { if (inApp) window.KiraApp.siteLogin(p.key); else pasteBox.hidden = !pasteBox.hidden; }, on ? 'ghost sm' : 'pri sm', 'upload') : null,
        on ? plButton('Login hatao', async () => { if (!(await confirmDialog(p.label + ' ka login hatao?', 'Auto apply is site par ruk jayega.', 'Haan, hatao'))) return; await plPost('/jobs/sessions/delete', { site: p.key }); toast('Login hata diya'); refresh(); }, 'ghost sm', 'trash') : null,
      ]), pasteBox)));
  }
  return card('shield', 'Login kahan chahiye', [
    el('p', { class: 'dim' }, plat.can_store
      ? 'Company forms (Greenhouse, Lever) par login nahi chahiye. Naukri, Internshala, Foundit, Shine par ek baar login connect karo to ek-click Apply wale jobs auto apply honge. Baaki sites par captcha/OTP ki wajah se aap khud apply karte ho. LinkedIn par automation account ke liye khatarnaak hai, isliye KIRA wahan kabhi apply nahi karti.'
      : 'Login save karne ke liye Worker mein TOKEN_ENC_KEY secret set karo (32 random bytes, base64). Uske bina KIRA login store nahi karti.'),
    box,
  ], null, rows.some((p) => p.mode === 'session' && !(p.session && p.session.connected) && p.waiting) ? 'hl' : '');
}

// Boss's own rules for auto apply + "Ab kya hoga" preview + test run
async function autoRulesCard(auto, plat, refresh) {
  const pv = await getJson('/jobs/auto-apply/preview?limit=25');
  const autoSites = plat.platforms.filter((p) => p.mode === 'form' || p.mode === 'session');
  const offSet = new Set(plat.off || []);
  const siteBox = el('div', { class: 'chips ig-tags', role: 'group', 'aria-label': 'Kin sites par auto apply' }, autoSites.map((p) => {
    const b = el('button', { class: 'chip' + (offSet.has(p.key) ? '' : ' on'), type: 'button', 'aria-pressed': String(!offSet.has(p.key)) }, p.label.replace(' (company forms)', ''));
    b.addEventListener('click', () => { if (offSet.has(p.key)) offSet.delete(p.key); else offSet.add(p.key); b.classList.toggle('on', !offSet.has(p.key)); b.setAttribute('aria-pressed', String(!offSet.has(p.key))); });
    return b;
  }));
  const block = el('input', { value: (auto.block || []).join(', '), placeholder: 'Company jahan apply NAHI karna (comma se): tcs, wipro', 'aria-label': 'Block companies', maxlength: '600' });
  const words = el('input', { value: (auto.words || []).join(', '), placeholder: 'Title mein ye shabd ho to skip: intern, trainee, sales', 'aria-label': 'Skip words', maxlength: '600' });
  const MODE = { auto: ['ok', 'Apply hoga'], 'login-needed': ['bad', 'Login chahiye'], manual: ['', 'Khud'], blocked: ['', 'Khud (LinkedIn)'], off: ['', 'Site band'], skip: ['', 'Rule se skip'], none: ['', 'Link nahi'] };
  return card('sliders', 'Auto apply ke niyam aur preview', [
    el('div', { class: 'lbl' }, 'Kin sites par auto apply chale (tap = on/off)'), siteBox,
    el('div', { class: 'two' }, [field('Block companies', block), field('Skip words (title)', words)]),
    el('div', { class: 'row' }, [plButton('Niyam save karo', async () => { await plPost('/jobs/auto-apply', { off: [...offSet], block: block.value, words: words.value }); toast('Niyam save ho gaye'); refresh(); }, 'pri', 'check'),
      plButton('Test run (submit nahi karega)', async () => {
        if (!(await confirmDialog('Test run chalayein?', 'KIRA forms bharke dekhegi par Submit KUCH nahi dabayegi, aur koi job apply nahi hoga. Result yahin dikhega.', 'Haan, test karo', false))) return;
        const r = await plPost('/jobs/auto-apply/run', { dry: true }); toast(r.message, r.ok ? undefined : 'bad'); refresh();
      }, 'ghost', 'check')]),
    el('div', { class: 'lbl' }, `Ab kya hoga: ${pv.will_apply || 0} job auto apply honge (limit tak)`),
    (pv.rows || []).length ? el('div', { class: 'list' }, pv.rows.map((r) => el('div', { class: 'li' }, el('span', { class: 'pill ' + (MODE[r.mode] || ['', ''])[0] }, (MODE[r.mode] || ['', r.mode])[1]),
      el('div', { class: 'body grow' }, el('b', {}, r.title), el('div', { class: 'faint' }, `${r.company} · ${r.match_pct}% · ${r.skip || r.label}`))))) : el('p', { class: 'dim' }, `${auto.min}%+ match ka koi naya job abhi nahi hai.`),
  ]);
}

async function jobStatsCard() {
  const s = await getJson('/jobs/stats');
  if (s.error) return null;
  const max = Math.max(1, ...s.days.map((d) => d.auto + d.hand));
  const bars = el('div', { class: 'row', style: 'align-items:flex-end;gap:4px;height:64px' }, s.days.map((d) => el('div', { title: `${d.day}: ${d.auto} auto, ${d.hand} haath se`, style: `flex:1;min-width:6px;height:${Math.max(4, Math.round(((d.auto + d.hand) / max) * 60))}px;border-radius:3px;background:${d.auto ? 'var(--accent)' : 'var(--hair)'}` })));
  return card('chart', 'Apply ka hisaab', [
    el('div', { class: 'row' }, [el('span', { class: 'pill' }, `Kul apply: ${s.applied_total}`), el('span', { class: 'pill ' + (s.reply_rate >= 10 ? 'ok' : '') }, `Jawab aaya: ${s.reply_rate}%`), el('span', { class: 'pill' }, `Interview: ${s.counts.interview}`), el('span', { class: 'pill ok' }, `Offer: ${s.counts.offer}`)]),
    el('div', { class: 'lbl' }, 'Pichhle 14 din (roz kitne apply hue, gaadha = auto)'), bars,
    s.by_source.length ? el('div', { class: 'list' }, s.by_source.map((x) => el('div', { class: 'li' }, el('div', { class: 'body grow' }, el('b', {}, x.source || 'unknown'), el('div', { class: 'faint' }, `${x.n} job · avg match ${x.avg}% · ${x.applied} apply · ${x.replies} jawab`))))) : null,
    s.followups_due.length ? el('div', { class: 'stack' }, el('div', { class: 'lbl' }, `Follow-up ka time aa gaya (${s.followups_due.length})`), el('div', { class: 'list' }, s.followups_due.map((j) => el('div', { class: 'li' }, el('div', { class: 'body grow' }, el('b', {}, j.title), el('div', { class: 'faint' }, `${j.company} · ${j.status}`)))))) : null,
  ]);
}

// Details of one job: full text, apply route, note, follow-up. Everything from the job site is written with textContent only.
function jobDetailPanel(j, route, refresh) {
  const note = el('input', { value: j.note || '', placeholder: 'Apna note (recruiter ka naam, kya baat hui)', 'aria-label': 'Note', maxlength: '300' });
  const fu = plSelect([['', 'Follow-up badlo'], ['3', '3 din baad'], ['7', '7 din baad'], ['14', '14 din baad'], ['0', 'Follow-up hatao']], '', 'Follow-up');
  fu.addEventListener('change', async () => { if (fu.value === '') return; try { await plPost(`/jobs/${j.id}/followup`, { days: Number(fu.value) }); toast('Follow-up set'); refresh(); } catch (e) { toast(String(e.message || e), 'bad'); } });
  const url = plSafeUrl(j.apply_link);
  return el('div', { class: 'ig-edit', hidden: true }, [
    route ? el('div', { class: 'row' }, el('span', { class: 'pill ' + (ROUTE_CLS[route.mode] || '') }, route.label), route.p && route.mode !== 'auto' ? el('span', { class: 'faint' }, route.p.note) : null) : null,
    j.skills ? el('div', { class: 'faint' }, 'Skills: ' + j.skills) : null,
    j.description ? el('div', { class: 'pre' }, j.description) : el('p', { class: 'dim' }, 'Is job ka description nahi mila.'),
    el('div', { class: 'faint' }, [j.posted ? 'Posted: ' + j.posted : '', j.applied_at ? 'Applied: ' + when(j.applied_at) : '', j.followup_at ? 'Follow-up: ' + when(j.followup_at) : ''].filter(Boolean).join(' · ')),
    field('Note', note), el('div', { class: 'row' }, [fu,
      plButton('Note save', async () => { await plPost(`/jobs/${j.id}/note`, { note: note.value }); toast('Note save'); refresh(); }, 'sm', 'check'),
      url ? el('button', { type: 'button', class: 'pill', onclick: () => copyText(url) }, 'Link copy') : null]),
  ]);
}
