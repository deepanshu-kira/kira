'use strict';
// YouTube tab (v5.2). Loaded before dash.js; everything here runs only when the tab is opened, so it can use dash.js helpers (el, card, send ...).
// Same safety rule as dash.js: server and YouTube text goes in with textContent / .value only, never as markup.
// What the tab changes on the channel goes through approval cards. The one exception is the thumbnail button: that is Boss's own click.

const ytState = { fresh: false, draft: null, board: null, photos: [], music: null, days: 28, lastVideo: null, seed: null, thumbSeed: null };
let ytThumbApi = null; // set by the thumbnail card so the Idea Lab can hand it an idea

const ytPost = async (path, body) => {
  const r = await send(path, 'POST', body);
  if (r.error) throw new Error(r.error);
  return r;
};
// run one button action: disable it while working, show errors as a toast
const ytBusy = (button, fn) => async () => {
  button.disabled = true;
  const old = [...button.childNodes]; button.replaceChildren('Ruko...');
  try { await fn(); } catch (e) { toast(String((e && e.message) || e), 'bad'); }
  button.replaceChildren(...old); button.disabled = false;
};
const ytButton = (label, fn, cls = '', ic) => { const b = btn(label, null, cls, ic); b.addEventListener('click', ytBusy(b, fn)); return b; };
const ytSelect = (pairs, label) => el('select', { 'aria-label': label }, pairs.map(([v, t]) => el('option', { value: v }, t)));
const ytVideoPick = (videos) => ytSelect([['', 'Video chuno'], ...videos.map((v) => [v.id, `${v.title} (${v.privacy})`])], 'Video chuno');

/** Shows the server's answer to a change: an approval card, or its message. */
function ytShowResult(box, r) {
  box.replaceChildren();
  if (r.pending && r.pending.length) r.pending.forEach((p) => box.append(approvalBox(p)));
  else box.append(el('div', { class: 'pre' }, r.say || r.text || 'Ho gaya.'));
  refreshBadge();
}
const ytAct = async (box, tool, args) => ytShowResult(box, await ytPost('/yt/act', { tool, args }));

/** "abhi" / "3 min pehle" for the "Data ..." label under the channel card. */
function ytAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - Number(ts)) / 60000));
  return m < 1 ? 'abhi ka hai' : m < 60 ? m + ' min pehle ka' : Math.round(m / 60) + ' ghante pehle ka';
}

// ---------------------------------------------------------------- the tab
async function youtubeTab(v) {
  // v5.6: the server keeps the first screen for 45 s (instant re-open, no quota). "Taaza karo" asks for a new copy.
  const d = await getJson('/yt/overview?days=' + ytState.days + (ytState.fresh ? '&fresh=1' : ''));
  ytState.fresh = false;
  if (d.error) return v.append(card('video', 'YouTube', el('p', { class: 'dim' }, d.error)));
  const videos = d.videos || [];
  const ch = d.channel;
  const days = ytSelect([['7', '7 din'], ['28', '28 din'], ['90', '90 din']], 'Analytics ke din');
  days.value = String(ytState.days);
  days.addEventListener('change', () => { ytState.days = Number(days.value); openTab('YouTube', true); });
  v.append(card('video', ch ? ch.title : 'YouTube channel', [
    ch ? el('div', { class: 'row' }, el('span', { class: 'pill', title: 'YouTube API 3 digit tak gol karta hai; exact number Studio mein' }, `Subscribers ${ytSubs(ch.subs)}`), el('span', { class: 'pill' }, `Views ${ch.views}`), el('span', { class: 'pill' }, `Videos ${ch.videos}`))
      : el('p', { class: 'dim' }, d.channel_error || 'Channel nahi mila. Settings mein Google jodo (write permission ke saath).'),
    field('Analytics', days),
    el('div', { class: 'pre' }, d.analytics || d.analytics_error || 'Analytics abhi nahi mila.'),
    d.units != null ? ytQuotaBox(d) : null,
    el('div', { class: 'row' },
      btn('Taaza karo', () => { ytState.fresh = true; openTab('YouTube', true); }, 'sm', 'refresh'),
      d.at ? el('span', { class: 'dim' }, 'Data ' + ytAgo(d.at)) : null),
  ], null, 'hl'));
  v.append(rmxYt(videos));
  v.append(ytAnalyzeCard(videos));
  v.append(card('upload', 'Video upload / dobara upload', [
    el('p', { class: 'dim' }, 'File chuno, title, description, tags, thumbnail lagao, phir abhi daalo ya schedule karo.'),
    btn('Naya upload', () => ytUploadSheet({}), 'pri', 'upload')]));
  v.append(ytVideosCard(videos, d.videos_error, d.playlists || []));
  v.append(ytChannelCard());
  v.append(ytMakerCard());
  v.append(ytThumbCard(videos));
}

// ---------------------------------------------------------------- 1) analyse a video, then apply title/description/tags
function ytAnalyzeCard(videos) {
  const file = el('input', { type: 'file', accept: 'video/*', 'aria-label': 'Video file' });
  const link = el('input', { placeholder: 'ya public YouTube link', 'aria-label': 'YouTube link' });
  const note = el('textarea', { rows: '2', placeholder: 'Video ke baare mein 1-2 line (optional)', 'aria-label': 'Note' });
  const out = el('div', { class: 'stack' });
  const picked = () => file.files[0] || null;
  const show = (r) => { ytState.draft = r; out.replaceChildren(ytDraftView(r, videos, picked)); };
  const need = () => { if (!file.files[0]) throw new Error('Pehle video file chuno.'); return file.files[0]; };

  const full = ytButton('Poori video analyze (awaaz ke saath)', async () => {
    const f = need();
    if (f.size > 90000000) throw new Error('90 MB se badi hai. "Frames se analyze" dabao.');
    const r = await (await api('/yt/analyze-file', { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream', 'x-file-mime': f.type || 'video/mp4', 'x-file-name': encodeURIComponent(f.name.slice(0, 80)), 'x-note': encodeURIComponent(note.value.slice(0, 400)) } })).json();
    if (r.error) throw new Error(r.error);
    show(r);
  }, 'pri', 'sparkles');
  const frames = ytButton('Frames se analyze (badi video)', async () => {
    const f = need();
    const cut = await ytCutFrames(f, 10);
    show(await ytPost('/yt/analyze-frames', { ...cut, name: f.name.slice(0, 80), note: note.value }));
  }, '', 'camera');
  const byLink = ytButton('Link se analyze', async () => show(await ytPost('/yt/analyze', { video: link.value, note: note.value })), '', 'globe');
  if (ytState.draft) out.append(ytDraftView(ytState.draft, videos, picked));
  return card('sparkles', 'Video analyze karo: title, description, tags', [
    el('p', { class: 'dim' }, 'Upload se pehle ya baad, dono chalega. Kuch bhi apne aap post nahi hota.'),
    field('Video file', file), el('div', { class: 'row' }, full, frames), field('Link', link), byLink, field('Note', note), out,
  ]);
}

/** N evenly spaced JPEG frames cut in the browser (the video itself is not sent). */
async function ytCutFrames(file, n) {
  const url = URL.createObjectURL(file);
  const vid = document.createElement('video');
  vid.muted = true; vid.preload = 'auto'; vid.playsInline = true;
  const once = (name) => new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error('Video padhne mein bahut time lag raha hai.')), 20000);
    vid.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true });
    vid.addEventListener('error', () => { clearTimeout(t); bad(new Error('Ye video browser mein nahi khul rahi.')); }, { once: true });
  });
  try {
    const ready = once('loadeddata'); vid.src = url; await ready;
    const dur = vid.duration;
    if (!Number.isFinite(dur) || dur <= 0) throw new Error('Video ki lambai pata nahi chali.');
    const w = 640, h = Math.max(2, Math.round((640 * vid.videoHeight) / (vid.videoWidth || 640)));
    const c = el('canvas', { width: w, height: h });
    const x = c.getContext('2d');
    const frames = [], times = [];
    for (let i = 0; i < n; i++) {
      const t = (dur * (i + 0.5)) / n;
      const seeked = once('seeked'); vid.currentTime = t; await seeked;
      x.drawImage(vid, 0, 0, w, h);
      frames.push({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.7).split(',')[1] });
      times.push(Math.round(t));
    }
    return { frames, times, duration: Math.round(dur) };
  } finally { URL.revokeObjectURL(url); }
}

/** The description exactly as it will be pasted: draft text + chapters (only if YouTube would accept them) + missing hashtags. */
function ytFullDescription(a) {
  let text = a.description || '';
  const sec = (t) => t.split(':').reduce((s, x) => s * 60 + Number(x), 0);
  const ch = a.chapters || [];
  const valid = ch.length >= 3 && sec(ch[0].time) === 0 && ch.every((c, i) => !i || sec(c.time) - sec(ch[i - 1].time) >= 10);
  if (valid && !/\n?0:00\s/.test(text)) text += '\n\n' + ch.map((c) => `${c.time} ${c.title}`).join('\n');
  const missing = (a.hashtags || []).filter((h) => !text.toLowerCase().includes(h.toLowerCase()));
  if (missing.length) text += '\n\n' + missing.join(' ');
  return text;
}

function ytDraftView(r, videos, picked) {
  const a = r.draft;
  if (!a) return el('div', { class: 'pre' }, r.text || 'Draft nahi mila.');
  const titles = ytSelect((a.titles || []).map((t) => [t, t]), 'Title options');
  const title = el('input', { value: (a.titles || [])[0] || '', maxlength: '100', 'aria-label': 'Title' });
  titles.addEventListener('change', () => { title.value = titles.value; });
  const desc = el('textarea', { rows: '9', 'aria-label': 'Description' }); desc.value = ytFullDescription(a);
  const tags = el('textarea', { rows: '3', 'aria-label': 'Tags' }); tags.value = (a.tags || []).join(', ');
  const target = ytVideoPick(videos);
  if (ytState.lastVideo) target.value = ytState.lastVideo;
  const result = el('div', { class: 'stack' });
  const apply = ytButton('Is video par lagao', async () => {
    if (!target.value) throw new Error('Kis video par lagana hai, wo chuno.');
    ytShowResult(result, await ytPost('/yt/apply', { video_id: target.value, title: title.value, description: desc.value, tags: tags.value, category_id: a.categoryId || undefined }));
  }, 'pri', 'check');
  return el('div', { class: 'stack' },
    field('Title options', titles), field('Title', title), field('Description', desc), field('Tags', tags),
    el('div', { class: 'row' }, btn('Title copy', () => copyText(title.value), 'sm', 'copy'), btn('Description copy', () => copyText(desc.value), 'sm', 'copy'), btn('Tags copy', () => copyText(tags.value), 'sm', 'copy')),
    field('Channel ki video', target), apply, result,
    btn('Is text ke saath upload karo', () => ytUploadSheet({ file: picked ? picked() : null, title: title.value, description: desc.value, tags: tags.value, categoryId: a.categoryId, short: a.format === 'short' }), '', 'upload'),
    el('div', { class: 'faint' }, 'Thumbnail ideas, Shorts cut points aur sudhaar:'), el('div', { class: 'pre' }, r.text || ''));
}

// v5.11: YouTube's quota day ends at midnight Pacific time; search and upload have their own 100-a-day limits.
function ytQuotaBar(label, used, cap) {
  const pct = cap ? Math.round((used / cap) * 100) : 0;
  return el('div', {}, el('div', { class: 'row' }, el('span', { class: 'dim' }, label), el('span', { class: 'grow' }), el('b', { class: 'dim' }, `${used}/${cap}`)), progress(pct, pct >= 80 ? 'bad' : pct >= 60 ? 'warn' : ''));
}
function ytQuotaBox(d) {
  const q = d.quota || {};
  return el('div', { class: 'stack' },
    ytQuotaBar('Aaj ka YouTube quota (units)', d.units, d.units_cap || 10000),
    q.mode === 'granular' ? ytQuotaBar('Search (rivals/trends)', q.search || 0, q.search_cap || 100) : null,
    q.mode === 'granular' ? ytQuotaBar('Uploads', q.upload || 0, q.upload_cap || 100) : null,
    q.reset_ist ? el('div', { class: 'dim' }, `Quota ${q.reset_ist} IST par reset hota hai (Pacific time ki raat 12 baje).`) : null);
}
/** The API rounds subscribers to 3 significant figures (also for the owner): show it as approximate. */
function ytSubs(v) { const n = Number(v); if (!Number.isFinite(n)) return String(v); return n >= 1000 ? '~' + n.toLocaleString('en-IN') : String(n); }

// ---------------------------------------------------------------- upload from this device (also used to upload an old video again)
/** Any picture as a 1280x720 JPEG under 10 MB (centre crop), base64. YouTube allows 50 MB since Sep 2026; KIRA's server takes 10 MB. */
async function ytThumbData(file) {
  const img = await createImageBitmap(file);
  const c = el('canvas', { width: 1280, height: 720 });
  ytCover(c.getContext('2d'), img, 1280, 720);
  for (const q of [0.92, 0.8, 0.65, 0.5]) { const data = c.toDataURL('image/jpeg', q).split(',')[1]; if (data.length * 0.75 <= 10000000) return data; }
  throw new Error('Thumbnail 10 MB se badi hai.');
}

/** Sends the file to the YouTube session the server opened. No token is in the browser: the one-time URL is the permission for this one upload. */
function ytPut(url, file, mime, onProgress) {
  const unsure = 'Upload ka jawab nahi mila. Dobara dabane se pehle YouTube Studio mein dekho ki video aa to nahi gayi.';
  return new Promise((ok, bad) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('content-type', mime);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      if (x.status < 200 || x.status >= 300) return bad(new Error('YouTube ne upload nahi liya (' + x.status + ').'));
      try { ok(JSON.parse(x.responseText)); } catch { bad(new Error(unsure)); }
    };
    x.onerror = () => bad(new Error(unsure));
    x.send(file);
  });
}

function ytUploadSheet(o) {
  const file = el('input', { type: 'file', accept: 'video/*', 'aria-label': 'Upload ki video file' });
  const title = el('input', { maxlength: '100', 'aria-label': 'Upload title' }); title.value = o.title || '';
  const desc = el('textarea', { rows: '6', maxlength: '5000', 'aria-label': 'Upload description' }); desc.value = o.description || '';
  const tags = el('textarea', { rows: '2', maxlength: '600', 'aria-label': 'Upload tags' }); tags.value = o.tags || '';
  const kind = ytSelect([['video', 'Video'], ['short', 'Short']], 'Upload type'); kind.value = o.short ? 'short' : 'video';
  const thumb = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Upload thumbnail' });
  const when = ytSelect([['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public abhi'], ['schedule', 'Schedule (tay samay par public)']], 'Kab dikhe');
  const at = el('input', { type: 'datetime-local', 'aria-label': 'Upload schedule samay' });
  const kids = ytSelect([['no', 'Nahi'], ['yes', 'Haan']], 'Bachchon ke liye');
  const synth = ytSelect([['no', 'Nahi'], ['yes', 'Haan (realistic AI/badla hua content)']], 'AI content disclosure');
  const status = el('div', { class: 'note', role: 'status' });
  const result = el('div', { class: 'stack' });
  let done = false;
  const go = ytButton('Upload karo', async () => {
    if (done) throw new Error('Ye upload ho chuki hai.');
    const video = o.file || file.files[0];
    if (!video) throw new Error('Video file chuno.');
    if (!title.value.trim()) throw new Error('Title likho.');
    const scheduled = when.value === 'schedule';
    if (scheduled && !at.value) throw new Error('Schedule ki tareekh aur samay chuno.');
    const picture = thumb.files[0] ? await ytThumbData(thumb.files[0]) : '';
    const plan = (scheduled ? `Schedule: ${at.value.replace('T', ' ')} IST` : `Privacy: ${when.value.toUpperCase()}`) + (synth.value === 'yes' ? '\nAI-content label: HAAN' : '');
    const warn = 'Dhyan: agar aapka Google API project audit pass nahi hai to ye video private mein LOCK ho jayegi aur baad mein public nahi hogi.';
    if (!(await confirmDialog('YouTube par upload karun?', `${title.value}\n${plan}\n\n${warn}`, 'Haan, upload', false))) return;
    const mime = (video.type || 'video/mp4').split(';')[0];
    const start = await ytPost('/yt/upload-start', { confirm: true, title: title.value, description: desc.value, tags: tags.value, kind: kind.value, category_id: o.categoryId || undefined,
      privacy: scheduled ? 'private' : when.value, publish_at: scheduled ? at.value + ':00+05:30' : undefined, made_for_kids: kids.value === 'yes', synthetic: synth.value === 'yes', size: video.size, mime });
    const up = await ytPut(start.url, video, mime, (p) => { status.textContent = `Upload ${p}%. Ye screen khuli rakho.`; });
    done = true;
    status.textContent = `Upload ho gaya. Video id ${up.id}. Abhi status: ${(up.status && up.status.privacyStatus) || '?'}. YouTube Studio mein ek baar check karo.`;
    if (picture) {
      try { await ytPost('/yt/thumbnail', { video_id: up.id, data: picture, mime: 'image/jpeg' }); result.append(el('div', {}, 'Thumbnail lag gaya.')); }
      catch (e) { result.append(el('div', { class: 'pre' }, 'Video upload ho gayi, par thumbnail nahi laga: ' + String(e.message || e))); }
    }
    if (o.oldId) {
      const old = el('div', { class: 'stack' });
      result.append(el('p', { class: 'dim' }, 'Purani video abhi bhi channel par hai. Nayi theek chal jaye to purani ko private kar sakte ho.'),
        ytButton('Purani video private karo', () => ytAct(old, 'youtube_set_privacy', { video_id: o.oldId, privacy: 'private' }), 'sm', 'lock'), old);
    }
  }, 'pri', 'upload');
  openSheet(o.oldId ? 'Dobara upload' : 'Upload', el('div', { class: 'stack' },
    o.oldId ? el('p', { class: 'dim' }, 'YouTube se purani file KIRA nikaal nahi sakti: wahi video apne phone/computer se chuno. Ye nayi video banegi; purane views aur comments saath nahi aate.') : null,
    o.file ? el('p', { class: 'dim' }, 'Video file: pehle wali hi jayegi.') : field('Video file', file),
    field('Title', title), field('Description', desc), field('Tags', tags), field('Type', kind), field('Thumbnail (optional)', thumb),
    field('Kab dikhe', when), field('Schedule samay (IST, sirf schedule ke liye)', at), field('Bachchon ke liye bani hai?', kids),
    field('Realistic AI se bana/badla content hai? (asli insaan, jagah ya ghatna jo sach nahi)', synth),
    el('p', { class: 'dim' }, 'Sirf AI voice-over, slides, cartoon ya saaf fiction ke liye "Nahi" theek hai. Realistic fake/badla hua content chhupana YouTube niyam ke khilaf hai.'),
    go, status, result));
}

// ---------------------------------------------------------------- 2) videos already on the channel
function ytVideosCard(videos, error, playlists) {
  if (!videos.length) return card('video', 'Meri videos', el('p', { class: 'dim' }, error || 'Koi video nahi mili.'));
  const row = (x) => el('div', { class: 'li' }, el('div', { class: 'body' }, el('div', { class: 'ttl' }, x.title), el('div', { class: 'meta' }, `${x.short ? 'Short' : 'Video'} · ${x.views} views · ${x.likes} likes · ${x.privacy} · ${x.published}`)),
    btn('Manage', () => ytManage(x, videos, playlists), 'sm', 'sliders'));
  return card('video', 'Meri videos', el('div', { class: 'list' }, videos.map(row)));
}

function ytManage(x, videos, playlists) {
  ytState.lastVideo = x.id;
  const out = el('div', { class: 'stack' });
  const seo = ytButton('SEO sudharo', async () => {
    const r = await ytPost('/yt/seo', { video_id: x.id });
    out.replaceChildren(ytDraftView(r, videos));
  }, 'pri', 'sparkles');
  const comments = ytButton('Comments', async () => {
    const r = await getJson('/yt/comments?video_id=' + encodeURIComponent(x.id));
    if (r.error) throw new Error(r.error);
    out.replaceChildren(r.items.length ? ytCommentsView(x.id, r.items) : el('p', { class: 'dim' }, 'Koi comment nahi.'));
  }, '', 'chat');
  const privacy = ytSelect([['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']], 'Privacy');
  privacy.value = x.privacy;
  const at = el('input', { type: 'datetime-local', 'aria-label': 'Schedule samay (IST)' });
  const list = ytSelect([['', 'Playlist chuno'], ...playlists.map((p) => [p.id, p.title])], 'Playlist');
  const synth = ytSelect([['no', 'Nahi'], ['yes', 'Haan']], 'AI content disclosure');
  if (x.synthetic === true) synth.value = 'yes';
  const result = el('div', { class: 'stack' });
  openSheet(x.title, el('div', { class: 'stack' },
    el('div', { class: 'row' }, seo, comments, ytButton('Khud edit karo', async () => out.replaceChildren(await ytEditForm(x.id)), '', 'edit')),
    ytButton('Dobara upload karo (nayi video banegi)', async () => {
      const r = await getJson('/yt/raw?video_id=' + encodeURIComponent(x.id));
      if (r.error) throw new Error(r.error);
      ytUploadSheet({ title: r.title, description: r.description, tags: r.tags.join(', '), short: x.short, oldId: x.id });
    }, '', 'repeat'),
    field('Privacy', privacy), ytButton('Privacy badlo', () => ytAct(result, 'youtube_set_privacy', { video_id: x.id, privacy: privacy.value })),
    field(`AI content label (abhi: ${x.synthetic == null ? 'set nahi' : x.synthetic ? 'haan' : 'nahi'})`, synth), ytButton('AI label badlo', () => ytAct(result, 'youtube_set_synthetic', { video_id: x.id, synthetic: synth.value }), '', 'sparkles'),
    field('Schedule (IST)', at), ytButton('Schedule karo', () => { if (!at.value) throw new Error('Tareekh aur samay chuno.'); return ytAct(result, 'youtube_schedule', { video_id: x.id, publish_at: at.value + ':00+05:30' }); }, '', 'calendar'),
    field('Playlist', list), ytButton('Playlist mein jodo', () => { if (!list.value) throw new Error('Playlist chuno.'); return ytAct(result, 'youtube_playlist_add', { playlist_id: list.value, video_id: x.id }); }, '', 'plus'),
    ytButton('Playlist se hatao', () => { if (!list.value) throw new Error('Playlist chuno.'); return ytAct(result, 'youtube_playlist_remove', { playlist_id: list.value, video_id: x.id }); }, '', 'x'),
    ytButton('Video delete (permanent)', () => ytAct(result, 'youtube_video_delete', { video_id: x.id }), 'bad', 'trash'),
    result, out));
}

const YT_KIND = { question: 'Sawal', praise: 'Tareef', spam: 'Spam jaisa', other: 'Baaki' };
function ytComment(c) {
  const reply = el('input', { placeholder: 'Reply likho', maxlength: '500', 'aria-label': 'Reply' });
  const result = el('div', { class: 'stack' });
  return el('section', { class: 'card' }, el('div', { class: 'row' }, el('b', {}, c.author), c.kind ? el('span', { class: 'badge ' + (c.kind === 'spam' ? 'bad' : c.kind === 'question' ? 'acc' : '') }, YT_KIND[c.kind] || c.kind) : null), el('div', { class: 'pre' }, c.text), el('div', { class: 'faint' }, `${c.likes} like · ${c.replies} reply · ${c.at}`), reply,
    el('div', { class: 'row' },
      ytButton('Reply', () => { if (!reply.value.trim()) throw new Error('Reply khali hai.'); return ytAct(result, 'youtube_reply', { comment_id: c.id, text: reply.value }); }, 'sm pri', 'send'),
      ytButton('Chhupao', () => ytAct(result, 'youtube_comment_moderate', { comment_id: c.id, action: 'hold' }), 'sm', 'lock'),
      ytButton('Delete', () => ytAct(result, 'youtube_comment_delete', { comment_id: c.id }), 'sm bad', 'trash')),
    result);
}
/** v5.7: comments with filter chips (Sab / Sawal / Tareef / Spam / Baaki), sawal first, and a "sawalon ke reply draft" button. Drafts are only text; posting is still an approval card. */
function ytCommentsView(videoId, items) {
  const order = { question: 0, praise: 1, other: 2, spam: 3 };
  const sorted = [...items].sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2) || b.likes - a.likes);
  const count = (k) => sorted.filter((x) => x.kind === k).length;
  let cur = 'all';
  const chips = el('div', { class: 'chips' }), list = el('div', { class: 'stack' });
  const paint = () => {
    chips.replaceChildren(...[['all', `Sab ${sorted.length}`], ['question', `Sawal ${count('question')}`], ['praise', `Tareef ${count('praise')}`], ['spam', `Spam ${count('spam')}`], ['other', `Baaki ${count('other')}`]]
      .map(([k, t]) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === cur), onclick: () => { cur = k; paint(); } }, (k === cur ? '● ' : '') + t)));
    const shown = sorted.filter((x) => cur === 'all' || x.kind === cur);
    list.replaceChildren(...(shown.length ? shown.map(ytComment) : [el('p', { class: 'dim' }, 'Is hisse mein koi comment nahi.')]));
  };
  const drafts = el('div', { class: 'stack' });
  const draftBtn = ytButton('Sawalon ke reply draft banao', async () => {
    const r = await ytPost('/yt/reply-drafts', { video_id: videoId });
    drafts.replaceChildren(el('div', { class: 'pre' }, r.text), btn('Copy', () => copyText(r.text), 'sm', 'copy'), el('p', { class: 'faint' }, 'Ye sirf draft hain. Posting ke liye KIRA se bolo: "ye replies bhej do" (approval aayegi).'));
  }, 'pri', 'sparkles');
  paint();
  return el('div', { class: 'stack' }, chips, draftBtn, drafts, list);
}

// ---------------------------------------------------------------- hand edits: no AI anywhere in this block
/** Only the fields Boss changed. An emptied box is refused: the tools treat empty text as "leave it as it is". */
function ytChanged(pairs) {
  const args = {};
  for (const [key, box, before] of pairs) {
    if (box.value === before) continue;
    if (!box.value.trim()) throw new Error('Khali karna yahan se nahi hota, YouTube Studio use karo.');
    args[key] = box.value;
  }
  if (!Object.keys(args).length) throw new Error('Kuch badla nahi hai.');
  return args;
}

async function ytEditForm(videoId) {
  const r = await getJson('/yt/raw?video_id=' + encodeURIComponent(videoId));
  if (r.error) throw new Error(r.error);
  const title = el('input', { maxlength: '100', 'aria-label': 'Naya title' }); title.value = r.title;
  const desc = el('textarea', { rows: '9', maxlength: '5000', 'aria-label': 'Nayi description' }); desc.value = r.description;
  const tags = el('textarea', { rows: '3', maxlength: '600', 'aria-label': 'Naye tags' }); tags.value = r.tags.join(', ');
  // compare with what the boxes held at the start (the browser normalises line breaks)
  const before = [title.value, desc.value, tags.value];
  const result = el('div', { class: 'stack' });
  const save = ytButton('Badlav save karo', async () => {
    const args = ytChanged([['title', title, before[0]], ['description', desc, before[1]], ['tags', tags, before[2]]]);
    ytShowResult(result, await ytPost('/yt/apply', { video_id: videoId, ...args }));
  }, 'pri', 'check');
  return el('div', { class: 'stack' }, field('Title', title), field('Description', desc), field('Tags (comma se alag)', tags), save, result);
}

function ytChannelCard() {
  const name = el('input', { maxlength: '120', placeholder: 'Playlist ka naam', 'aria-label': 'Playlist ka naam' });
  const privacy = ytSelect([['public', 'Public'], ['unlisted', 'Unlisted'], ['private', 'Private']], 'Playlist privacy');
  const made = el('div', { class: 'stack' });
  const create = ytButton('Playlist banao', () => { if (!name.value.trim()) throw new Error('Naam likho.'); return ytAct(made, 'youtube_playlist_create', { title: name.value, privacy: privacy.value }); }, 'pri', 'plus');
  const about = el('div', { class: 'stack' });
  const load = ytButton('Channel description / keywords badlo', async () => {
    const r = await getJson('/yt/channel-raw');
    if (r.error) throw new Error(r.error);
    const desc = el('textarea', { rows: '6', maxlength: '1000', 'aria-label': 'Channel description' }); desc.value = r.description;
    const keys = el('textarea', { rows: '2', maxlength: '450', 'aria-label': 'Channel keywords' }); keys.value = r.keywords;
    const before = [desc.value, keys.value];
    const result = el('div', { class: 'stack' });
    about.replaceChildren(field('Channel description', desc), field('Channel keywords', keys), ytButton('Channel save karo', () => ytAct(result, 'youtube_channel_update', ytChanged([['description', desc, before[0]], ['keywords', keys, before[1]]])), 'pri', 'check'), result);
  }, '', 'edit');
  return card('sliders', 'Playlist aur channel (bina AI)', [field('Nayi playlist', name), field('Privacy', privacy), create, made, load, about]);
}

// ---------------------------------------------------------------- 3) video maker: text slides + photos + KIRA's voice, recorded in this browser
const ytSceneLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12).map((l) => {
  const i = l.indexOf('|');
  return i < 0 ? { screen: l.slice(0, 90), voice: l.slice(0, 300) } : { screen: l.slice(0, i).trim().slice(0, 90), voice: l.slice(i + 1).trim().slice(0, 300) };
});

function ytWrap(x, text, maxWidth) {
  const lines = [];
  let cur = '';
  for (const w of String(text).split(/\s+/)) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && x.measureText(next).width > maxWidth) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
function ytCover(x, img, w, h, zoom = 1) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  x.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
}
function ytSlide(x, w, h, scene, photo, progress, idx = 0) {
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1b1446'); g.addColorStop(1, '#05060a');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const size = Math.round(Math.min(w, h) * (photo ? 0.072 : 0.085));
  if (photo) {
    // Ken Burns: every scene moves differently (zoom in, zoom out, pan left, pan right), so a still picture feels like footage
    const dir = idx % 4;
    const z = dir === 1 ? 1.16 - 0.12 * progress : 1.04 + 0.12 * progress;
    const sc = Math.max(w / photo.width, h / photo.height) * z;
    const pan = (dir === 2 ? -1 : dir === 3 ? 1 : 0) * (progress - 0.5) * w * 0.07;
    x.drawImage(photo, (w - photo.width * sc) / 2 + pan, (h - photo.height * sc) / 2, photo.width * sc, photo.height * sc);
    const sh = x.createLinearGradient(0, h * 0.38, 0, h); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.85)');
    x.fillStyle = sh; x.fillRect(0, 0, w, h);
    x.font = `700 ${size}px Poppins, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const lines = ytWrap(x, scene.screen, w * 0.88).slice(0, 3);
    const y0 = h * 0.70 - ((lines.length - 1) / 2) * size * 1.22;
    x.lineWidth = Math.max(6, size * 0.2); x.strokeStyle = 'rgba(0,0,0,.9)'; x.fillStyle = '#fff';
    lines.forEach((l, i) => { x.strokeText(l, w / 2, y0 + i * size * 1.22); x.fillText(l, w / 2, y0 + i * size * 1.22); });
    x.font = `500 ${Math.round(size * 0.46)}px Inter, sans-serif`; x.fillStyle = 'rgba(255,255,255,.92)';
    const sub = ytWrap(x, scene.voice, w * 0.86).slice(0, 3);
    sub.forEach((l, i) => x.fillText(l, w / 2, h * 0.89 + (i - (sub.length - 1) / 2) * size * 0.62));
  } else {
    x.font = `700 ${size}px Poppins, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
    const lines = ytWrap(x, scene.screen, w * 0.86);
    lines.forEach((l, i) => x.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.3));
    x.font = `500 ${Math.round(size * 0.5)}px Inter, sans-serif`;
    const sub = ytWrap(x, scene.voice, w * 0.86).slice(0, 4);
    sub.forEach((l, i) => x.fillText(l, w / 2, h * 0.84 + (i - (sub.length - 1) / 2) * size * 0.7));
  }
  if (progress < 0.1) { x.fillStyle = `rgba(0,0,0,${(1 - progress / 0.1) * 0.8})`; x.fillRect(0, 0, w, h); } // soft fade-in at every scene change
}

/** KIRA's server voice for one line as an AudioBuffer, or null when the voice is not available. */
async function ytVoice(ac, text) {
  if (!text) return null;
  const res = await api('/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, persona: activeAI }) });
  if (res.status !== 200) return null;
  const r = await res.json();
  if (!r.pcm) return null;
  const bin = atob(r.pcm), n = Math.floor(bin.length / 2);
  if (!n) return null;
  const buf = ac.createBuffer(1, n, r.rate || 24000), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) { let s = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); if (s > 32767) s -= 65536; ch[i] = s / 32768; }
  return buf;
}

/** Records the slides in real time. Returns { blob, ext, silent } where silent counts scenes that got no voice. */
async function ytRender(scenes, short, canvas, status, opts = {}) {
  if (!window.MediaRecorder || !canvas.captureStream) throw new Error('Is browser mein video nahi ban sakti. Chrome use karo.');
  const type = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('Is browser mein video format support nahi hai.');
  const w = short ? 720 : 1280, h = short ? 1280 : 720;
  canvas.width = w; canvas.height = h;
  const x = canvas.getContext('2d');
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  try {
    await ac.resume();
    const photos = [];
    if (!opts.images) for (const f of ytState.photos) photos.push(await createImageBitmap(f));
    const pic = (i) => (opts.images ? opts.images[i] || null : photos.length ? photos[i % photos.length] : null);
    const voices = [];
    for (let i = 0; i < scenes.length; i++) { status.textContent = `Awaaz ban rahi hai ${i + 1}/${scenes.length}...`; voices.push(await ytVoice(ac, scenes[i].voice)); }
    const out = ac.createMediaStreamDestination();
    let music = null;
    if (ytState.music) {
      music = ac.createBufferSource(); music.buffer = await ac.decodeAudioData(await ytState.music.arrayBuffer()); music.loop = true;
      const gain = ac.createGain(); gain.gain.value = 0.12; music.connect(gain); gain.connect(out);
    }
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4000000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((ok) => { rec.onstop = ok; });
    ytSlide(x, w, h, scenes[0], pic(0), 0, 0);
    rec.start(1000);
    if (music) music.start();
    for (let i = 0; i < scenes.length; i++) {
      status.textContent = `Record ho raha hai ${i + 1}/${scenes.length}. Ye screen khuli rakho.`;
      const voice = voices[i];
      const secs = voice ? voice.duration + 0.4 : Math.max(2.5, scenes[i].voice.split(/\s+/).length / 2.4);
      if (voice) { const src = ac.createBufferSource(); src.buffer = voice; src.connect(out); src.start(); }
      const begin = performance.now();
      await new Promise((done) => {
        const timer = setInterval(() => {
          const p = Math.min(1, (performance.now() - begin) / (secs * 1000));
          ytSlide(x, w, h, scenes[i], pic(i), p, i);
          if (p >= 1) { clearInterval(timer); done(); }
        }, 33);
      });
    }
    if (music) music.stop();
    rec.stop(); await stopped;
    const mime = type.split(';')[0];
    return { blob: new Blob(chunks, { type: mime }), ext: mime === 'video/mp4' ? 'mp4' : 'webm', silent: voices.filter((vc, i) => !vc && scenes[i].voice).length };
  } finally { ac.close(); }
}

/** Decodes a base64 picture from /yt/ai-image into an ImageBitmap. */
const ytBitmap = async (r) => createImageBitmap(await (await fetch(`data:${r.mime};base64,${r.data}`)).blob());

function ytMakerCard() {
  const topic = el('input', { placeholder: 'jaise: 5 phone settings jo battery bachati hain', maxlength: '300', 'aria-label': 'Video topic' });
  const kind = ytSelect([['short', 'Short (9:16)'], ['video', 'Video (16:9)']], 'Video type');
  const script = el('textarea', { rows: '8', placeholder: 'Har line ek scene:  screen par text | bolne wali line', 'aria-label': 'Scenes' });
  const meta = el('div', { class: 'stack' });
  const photos = el('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Photos' });
  const music = el('input', { type: 'file', accept: 'audio/*', 'aria-label': 'Background music' });
  const aiOn = el('input', { type: 'checkbox', 'aria-label': 'AI pictures' }); aiOn.checked = true;
  const canvas = el('canvas', { width: 720, height: 1280, hidden: true }); canvas.style.maxWidth = '260px';
  const status = el('div', { class: 'note', role: 'status' });
  const result = el('div', { class: 'stack' });
  let lastImages = null; // AI pictures of the last auto video: "Video banao" after editing the script reuses them
  const paintMeta = (b) => meta.replaceChildren(el('div', { class: 'faint' }, 'Upload ke liye:'), el('div', { class: 'pre' }, `${b.title}\n\n${b.description}\n\n${b.tags.join(', ')}`),
    btn('Title, description, tags copy', () => copyText(`${b.title}\n\n${b.description}\n\n${b.tags.join(', ')}`), 'sm', 'copy'));
  const fillScript = (b) => { ytState.board = b; script.value = b.scenes.map((s) => `${s.screen} | ${s.voice}`).join('\n'); paintMeta(b); };
  const write = ytButton('Script likho', async () => { fillScript(await ytPost('/yt/storyboard', { topic: topic.value, kind: kind.value })); lastImages = null; }, '', 'edit');

  /** Records the video from the scenes (+ pictures), then shows the player with download and upload. */
  const finish = async (scenes, images) => {
    ytState.photos = [...photos.files].slice(0, 12); ytState.music = music.files[0] || null;
    canvas.hidden = false; result.replaceChildren();
    const r = await ytRender(scenes, kind.value === 'short', canvas, status, images ? { images } : {});
    canvas.hidden = true;
    status.textContent = r.silent ? `Video ban gayi, par ${r.silent} scene mein awaaz nahi aayi (voice limit ya Gemini key).` : 'Video ban gayi.';
    keepFile(r.blob, (ytState.board && ytState.board.title) || 'AI video', 'kira-video'); // v5.7: also kept in the Nateeje tab
    const url = URL.createObjectURL(r.blob);
    const player = el('video', { controls: true, src: url }); player.style.maxWidth = '100%'; player.style.maxHeight = '420px';
    const made = ytState.board || {};
    result.append(player, btn('YouTube par upload / schedule karo', () => ytUploadSheet({ file: r.blob, title: made.title, description: made.description, tags: (made.tags || []).join(', '), short: kind.value === 'short' }), 'pri', 'upload'), APP
      ? el('p', { class: 'dim' }, 'App ke andar video save nahi hoti, par yahin se upload kar sakte ho.')
      : el('a', { class: 'btn pri', href: url, download: `kira-video.${r.ext}` }, 'Download video'));
  };

  const make = ytButton('Video banao', async () => {
    const scenes = ytSceneLines(script.value);
    if (!scenes.length) throw new Error('Pehle script likho.');
    await finish(scenes, lastImages && lastImages.length === scenes.length ? lastImages : null);
  }, '', 'video');

  // One button: script -> one AI picture per scene -> voice + motion + captions -> finished video.
  const auto = ytButton('AI se poori video banao', async () => {
    if (!topic.value.trim()) throw new Error('Pehle topic likho (ya Idea Lab se idea chuno).');
    result.replaceChildren(); status.textContent = 'AI script likh raha hai...';
    const b = await ytPost('/yt/storyboard', { topic: topic.value, kind: kind.value });
    fillScript(b);
    const short = kind.value === 'short', images = [];
    let failed = 0, why = '', stop = false;
    if (aiOn.checked) {
      const total = Math.min(b.scenes.length, 10);
      for (let i = 0; i < b.scenes.length; i++) {
        if (stop || i >= total) { images.push(null); continue; }
        status.textContent = `AI picture ban rahi hai ${i + 1}/${total}... (har picture ~10-20 second)`;
        try {
          const r = await ytPost('/yt/ai-image', { prompt: b.scenes[i].visual || `${b.scenes[i].screen}. ${topic.value}`, aspect: short ? '9:16' : '16:9', kind: 'scene' });
          images.push(await ytBitmap(r));
        } catch (e) {
          failed++; why = why || String((e && e.message) || e); images.push(null);
          if (/limit|key|plan|allow|mana/i.test(why)) stop = true; // a refusal that will repeat: do not waste time on the other scenes
        }
      }
    }
    lastImages = images.some(Boolean) ? images : null;
    await finish(ytSceneLines(script.value), lastImages);
    if (failed) status.textContent += ` ${failed} scene ki AI picture nahi bani (${why}). Un scenes mein text slide hai.`;
  }, 'pri', 'sparkles');

  const topicBox = card('camera', 'AI Video Studio (script + AI pictures + KIRA ki awaaz)', [
    el('p', { class: 'dim' }, 'Topic likho aur "AI se poori video banao" dabao: KIRA script likhti hai, har scene ki AI picture banati hai, apni awaaz, motion aur captions lagati hai. Ye AI-picture slideshow video hai (asli AI footage nahi). Ek video mein ~7-10 AI pictures lagti hain.'),
    field('Topic', topic), field('Type', kind),
    el('label', { class: 'row' }, aiOn, el('span', {}, 'AI pictures use karo (band karoge to sirf text slides)')),
    auto, status, canvas, result,
    el('details', {}, el('summary', {}, 'Manual: script khud badlo, photos / music lagao'),
      el('div', { class: 'stack' }, write, field('Scenes (badal sakte ho)', script), field('Photos (optional)', photos), field('Background music (optional, copyright-free hi)', music), make)),
    meta,
  ]);
  if (ytState.board) paintMeta(ytState.board);
  const seed = ytState.seed;
  if (seed && seed.topic) {
    topic.value = seed.topic; kind.value = seed.kind === 'video' ? 'video' : 'short'; ytState.seed = null;
    setTimeout(() => { topicBox.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (seed.auto) auto.click(); }, 500);
  }
  return topicBox;
}

// ---------------------------------------------------------------- 4) thumbnail maker (1280x720)
const YT_THUMB_STYLES = {
  punch: { name: 'Peela punch', colour: '#ffe600', badge: '#e11d1d', shade: 0.78 },
  clean: { name: 'Safed clean', colour: '#ffffff', badge: '#2563eb', shade: 0.6 },
  fire: { name: 'Laal fire', colour: '#ff3b3b', badge: '#ffe600', shade: 0.82 },
  neon: { name: 'Neon hara', colour: '#39ff88', badge: '#7b6cff', shade: 0.8 },
};
function ytThumbCard(videos) {
  const text = el('input', { placeholder: 'max 4 shabd (jaise: YE GALTI MAT KARO)', maxlength: '40', 'aria-label': 'Thumbnail text' });
  const badge = el('input', { placeholder: 'chhota tag (jaise: NEW, SHOCKING) - optional', maxlength: '14', 'aria-label': 'Thumbnail tag' });
  const styleSel = ytSelect(Object.entries(YT_THUMB_STYLES).map(([k, v]) => [k, v.name]), 'Style');
  const place = ytSelect([['bottom', 'Text neeche'], ['middle', 'Text beech mein'], ['top', 'Text upar']], 'Text jagah');
  const idea = el('input', { placeholder: 'AI ko batao picture kaisi ho: jaise "phone se nikalta dhuan, laal-neela roshni"', maxlength: '300', 'aria-label': 'AI picture idea' });
  const photo = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Apni photo' });
  const canvas = el('canvas', { width: 1280, height: 720 }); canvas.style.width = '100%';
  const target = ytVideoPick(videos);
  const options = el('div', { class: 'row' });
  let bg = null, up = null;
  const paint = () => {
    const st = YT_THUMB_STYLES[styleSel.value] || YT_THUMB_STYLES.punch;
    const x = canvas.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1280, 720); g.addColorStop(0, '#3b1d8f'); g.addColorStop(1, '#0b0b14');
    x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
    if (bg) ytCover(x, bg, 1280, 720); else if (up) ytCover(x, up, 1280, 720);
    if (bg && up) { // your own photo sits on the right with a glowing frame
      const pw = 430, ph = 560, px = 1280 - pw - 50, py = 80;
      x.save(); x.shadowColor = st.colour; x.shadowBlur = 40; x.fillStyle = st.colour; x.beginPath(); x.roundRect(px - 8, py - 8, pw + 16, ph + 16, 28); x.fill(); x.restore();
      x.save(); x.beginPath(); x.roundRect(px, py, pw, ph, 22); x.clip(); ytCover(x, up, pw, ph); x.restore();
    }
    // contrast boost + vignette so text always reads
    const shade = x.createLinearGradient(0, 220, 0, 720); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, `rgba(0,0,0,${st.shade})`);
    x.fillStyle = shade; x.fillRect(0, 0, 1280, 720);
    const vg = x.createRadialGradient(640, 360, 300, 640, 360, 820); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
    x.fillStyle = vg; x.fillRect(0, 0, 1280, 720);
    x.font = '800 132px Poppins, sans-serif'; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.lineJoin = 'round'; x.lineWidth = 18; x.strokeStyle = '#000'; x.fillStyle = st.colour;
    const maxW = bg && up ? 700 : 1160;
    const lines = ytWrap(x, text.value.toUpperCase(), maxW).slice(0, 3);
    const total = lines.length * 150, top = place.value === 'top' ? 70 : place.value === 'middle' ? (720 - total) / 2 : 720 - 50 - total;
    x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 18;
    lines.forEach((l, i) => { const y = top + 118 + i * 150; x.strokeText(l, 60, y); x.fillText(l, 60, y); });
    x.shadowBlur = 0;
    if (badge.value.trim()) {
      x.font = '800 54px Poppins, sans-serif'; const t = badge.value.trim().toUpperCase(), tw = x.measureText(t).width + 56;
      x.fillStyle = st.badge; x.beginPath(); x.roundRect(48, 44, tw, 84, 16); x.fill();
      x.fillStyle = st.badge === '#ffe600' ? '#000' : '#fff'; x.textBaseline = 'middle'; x.fillText(t, 76, 88);
    }
  };
  for (const c of [text, badge, styleSel, place]) c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', paint);
  photo.addEventListener('change', async () => { try { up = photo.files[0] ? await createImageBitmap(photo.files[0]) : null; paint(); } catch { toast('Ye photo nahi khuli', 'bad'); } });
  paint();

  // AI backgrounds: 3 options at once, tap the one you like
  const aiMake = async (prompt) => {
    const q = String(prompt || idea.value || text.value || '').trim();
    if (!q) throw new Error('AI ko picture ka idea likho.');
    options.replaceChildren(el('span', { class: 'dim' }, 'AI 3 background bana raha hai (~20-30 second)...'));
    const got = await Promise.allSettled([0, 1, 2].map((i) => ytPost('/yt/ai-image', { prompt: q + (i ? `. Variation ${i + 1}: different angle and colour mood.` : ''), aspect: '16:9', kind: 'thumb' })));
    const ok = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
    if (!ok.length) { options.replaceChildren(); throw got[0].reason || new Error('AI picture nahi bani.'); }
    options.replaceChildren();
    for (const r of ok) {
      const b = await ytBitmap(r);
      const t = el('button', { class: 'btn', type: 'button', 'aria-label': 'Ye background chuno' });
      const mini = el('canvas', { width: 192, height: 108 }); mini.getContext('2d').drawImage(b, 0, 0, 192, 108); t.append(mini);
      t.addEventListener('click', () => { bg = b; paint(); toast('Background laga diya'); });
      options.append(t);
      if (!bg) { bg = b; paint(); }
    }
    if (ok.length < 3) options.append(el('span', { class: 'dim' }, `${3 - ok.length} option nahi bana (${String((got.find((g) => g.status === 'rejected') || {}).reason?.message || '').slice(0, 80)})`));
  };
  const aiBtn = ytButton('AI se 3 background banao', () => aiMake(), 'pri', 'sparkles');
  ytThumbApi = { seed: (p, t, go) => { if (p) idea.value = p; if (t) { text.value = t; paint(); } if (go) setTimeout(() => aiBtn.click(), 400); } };

  const jpeg = () => { for (const q of [0.92, 0.8, 0.65, 0.5]) { const data = canvas.toDataURL('image/jpeg', q).split(',')[1]; if (data.length * 0.75 <= 10000000) return data; } throw new Error('Thumbnail 10 MB se badi hai.'); };
  const put = ytButton('Video par lagao', async () => {
    if (!target.value) throw new Error('Video chuno.');
    if (!(await confirmDialog('Ye thumbnail video par lagaun?', target.options[target.selectedIndex].text, 'Haan, lagao', false))) return;
    const data = jpeg();
    toast((await ytPost('/yt/thumbnail', { video_id: target.value, data, mime: 'image/jpeg', label: text.value })).text);
    // v5.7: the thumbnail that went live is also kept in the Nateeje tab
    try { const bin = atob(data), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); keepFile(new Blob([u8], { type: 'image/jpeg' }), 'Thumbnail: ' + (text.value || target.options[target.selectedIndex].text).slice(0, 80), 'thumbnail'); } catch { /* keeping a copy is optional */ }
  }, 'pri', 'upload');
  const save = APP ? null : btn('Download', () => canvas.toBlob((b) => downloadBlob(b, 'thumbnail.jpg'), 'image/jpeg', 0.92), '', 'download');
  const box = card('edit', 'Thumbnail studio (AI background + text + style)', [
    canvas,
    el('p', { class: 'dim' }, 'AI se background banao, apni photo lagao, bada text likho, style chuno. Thumbnail 1280x720 banta hai.'),
    field('AI picture ka idea', idea), aiBtn, options,
    field('Text', text), field('Tag (optional)', badge), field('Style', styleSel), field('Text kahan', place),
    field('Apni photo (optional)', photo), field('Video', target), el('div', { class: 'row' }, put, save),
  ]);
  const ts = ytState.thumbSeed;
  if (ts) { ytState.thumbSeed = null; ytThumbApi.seed(ts.prompt, ts.text, true); setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'start' }), 600); }
  return box;
}

// ---------------------------------------------------------------- 5) Idea Lab tab (v5.5): niche, research, idea bank, full production brief, one tap to AI video / AI thumbnail
async function ideaLabTab(v) {
  const first = await getJson('/yt/lab');
  if (first.error) return v.append(card('bulb', 'Idea Lab', el('p', { class: 'dim' }, first.error)));
  const bankBox = el('div', { class: 'stack' });
  const briefBox = el('div', { class: 'stack' });
  const nicheIn = el('input', { placeholder: 'jaise: Hindi tech tips', maxlength: '100', 'aria-label': 'Niche' });
  const audIn = el('input', { placeholder: 'kiske liye (optional)', maxlength: '160', 'aria-label': 'Audience' });
  const langIn = el('input', { placeholder: 'bhasha (jaise Hinglish)', maxlength: '30', 'aria-label': 'Bhasha' });
  const focus = el('input', { placeholder: 'kisi topic par focus (optional): jaise battery, AI tools', maxlength: '80', 'aria-label': 'Focus' });
  const nicheNote = el('div', { class: 'dim' });
  const paint = (d) => {
    const n = d.niche;
    nicheNote.textContent = n ? `Abhi niche: ${n.niche}${n.audience ? ' | ' + n.audience : ''}${n.language ? ' | ' + n.language : ''}` : 'Niche set nahi hai: KIRA tumhare channel se andaza lagati hai. Channel purana ho to niche yahan likh do.';
    if (n && !nicheIn.value) { nicheIn.value = n.niche || ''; audIn.value = n.audience || ''; langIn.value = n.language || ''; }
    const bank = d.bank || [];
    bankBox.replaceChildren(...(bank.length ? bank.map((i) => {
      const k = i.kind === 'short' ? 'short' : 'video';
      return el('div', { class: 'li' }, el('div', { class: 'body' },
        el('div', { class: 'row' }, el('span', { class: 'badge acc' }, i.kind === 'short' ? 'Short' : 'Long'), el('span', { class: 'faint' }, '#' + i.id + (i.status === 'sent' ? ' · brief mil chuka' : ''))),
        el('strong', {}, i.title), i.hook ? el('div', { class: 'dim' }, 'Hook: ' + i.hook) : null, i.why ? el('div', { class: 'faint' }, i.why) : null,
        el('div', { class: 'row' },
          ytButton('Poora brief', async () => { const r = await ytPost('/yt/lab/brief', { idea: i.id, kind: i.kind }); briefBox.replaceChildren(el('div', { class: 'pre' }, r.text), btn('Brief copy', () => copyText(r.text), 'sm', 'copy')); briefBox.scrollIntoView({ behavior: 'smooth' }); paint(r); }, 'sm', 'bulb'),
          btn('AI video banao', () => { ytState.seed = { topic: i.title + (i.hook ? '. ' + i.hook : ''), kind: k, auto: true }; openTab('YouTube', true); }, 'sm pri', 'sparkles'),
          btn('AI thumbnail', () => { ytState.thumbSeed = { prompt: i.title, text: i.title.split(/\s+/).slice(0, 4).join(' ') }; openTab('YouTube', true); }, 'sm', 'edit'))));
    }) : [el('p', { class: 'dim' }, 'Idea bank khali hai. "Naye ideas research karo" dabao (30-60 second lagte hain).')]));
  };
  paint(first);
  v.append(card('bulb', 'YouTube Idea Lab', [
    el('p', { class: 'dim' }, 'KIRA tumhara channel aur niche padhkar naye Shorts + long video ideas banati hai (roz raat 1:00 IST). Roz subah 8:00 IST ek idea ka poora brief aata hai. Yahin se abhi bhi chala sakte ho, ya bolo: "aaj ka idea", "naye ideas research karo", "meri niche Hindi tech tips hai".'),
    nicheNote], null, 'hl'));
  v.append(card('target', 'Niche set karo', [field('Niche', nicheIn), field('Audience', audIn), field('Bhasha', langIn),
    ytButton('Niche save karo', async () => { if (!nicheIn.value.trim()) throw new Error('Niche likho.'); const r = await ytPost('/yt/lab/niche', { niche: nicheIn.value, audience: audIn.value, language: langIn.value }); toast(r.text); paint(r); }, 'pri', 'check')]));
  v.append(card('search', 'Naye ideas research karo', [field('Focus (optional)', focus),
    ytButton('Naye ideas research karo', async () => { toast('Research chal rahi hai, 30-60 second lagenge'); const r = await ytPost('/yt/lab/research', { focus: focus.value }); toast('Naye ideas aa gaye'); paint(r); }, 'pri', 'sparkles')]));
  v.append(card('inbox', 'Idea bank', bankBox));
  v.append(card('edit', 'Production brief', [el('p', { class: 'dim' }, 'Kisi idea ke "Poora brief" par dabao: scene-by-scene voice-over, AI prompts, thumbnail prompt, title, description, tags.'), briefBox]));
}
