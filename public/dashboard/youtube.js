'use strict';
// YouTube tab (v5.2). Loaded before dash.js; everything here runs only when the tab is opened, so it can use dash.js helpers (el, card, send ...).
// Same safety rule as dash.js: server and YouTube text goes in with textContent / .value only, never as markup.
// What the tab changes on the channel goes through approval cards. The one exception is the thumbnail button: that is Boss's own click.

const ytState = { draft: null, board: null, photos: [], music: null, days: 28, lastVideo: null };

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

// ---------------------------------------------------------------- the tab
async function youtubeTab(v) {
  const d = await getJson('/yt/overview?days=' + ytState.days);
  if (d.error) return v.append(card('video', 'YouTube', el('p', { class: 'dim' }, d.error)));
  const videos = d.videos || [];
  const ch = d.channel;
  const days = ytSelect([['7', '7 din'], ['28', '28 din'], ['90', '90 din']], 'Analytics ke din');
  days.value = String(ytState.days);
  days.addEventListener('change', () => { ytState.days = Number(days.value); openTab('YouTube', true); });
  v.append(card('video', ch ? ch.title : 'YouTube channel', [
    ch ? el('div', { class: 'row' }, el('span', { class: 'pill' }, `Subscribers ${ch.subs}`), el('span', { class: 'pill' }, `Views ${ch.views}`), el('span', { class: 'pill' }, `Videos ${ch.videos}`))
      : el('p', { class: 'dim' }, d.channel_error || 'Channel nahi mila. Settings mein Google jodo (write permission ke saath).'),
    field('Analytics', days),
    el('div', { class: 'pre' }, d.analytics || d.analytics_error || 'Analytics abhi nahi mila.'),
  ], null, 'hl'));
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

// ---------------------------------------------------------------- upload from this device (also used to upload an old video again)
/** Any picture as a 1280x720 JPEG under 2 MB (centre crop), base64. */
async function ytThumbData(file) {
  const img = await createImageBitmap(file);
  const c = el('canvas', { width: 1280, height: 720 });
  ytCover(c.getContext('2d'), img, 1280, 720);
  for (const q of [0.92, 0.8, 0.65, 0.5]) { const data = c.toDataURL('image/jpeg', q).split(',')[1]; if (data.length * 0.75 <= 2000000) return data; }
  throw new Error('Thumbnail 2 MB se badi hai.');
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
    const plan = scheduled ? `Schedule: ${at.value.replace('T', ' ')} IST` : `Privacy: ${when.value.toUpperCase()}`;
    const warn = 'Dhyan: agar aapka Google API project audit pass nahi hai to ye video private mein LOCK ho jayegi aur baad mein public nahi hogi.';
    if (!(await confirmDialog('YouTube par upload karun?', `${title.value}\n${plan}\n\n${warn}`, 'Haan, upload', false))) return;
    const mime = (video.type || 'video/mp4').split(';')[0];
    const start = await ytPost('/yt/upload-start', { confirm: true, title: title.value, description: desc.value, tags: tags.value, kind: kind.value, category_id: o.categoryId || undefined,
      privacy: scheduled ? 'private' : when.value, publish_at: scheduled ? at.value + ':00+05:30' : undefined, made_for_kids: kids.value === 'yes', size: video.size, mime });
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
    field('Kab dikhe', when), field('Schedule samay (IST, sirf schedule ke liye)', at), field('Bachchon ke liye bani hai?', kids), go, status, result));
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
    out.replaceChildren(...(r.items.length ? r.items.map(ytComment) : [el('p', { class: 'dim' }, 'Koi comment nahi.')]));
  }, '', 'chat');
  const privacy = ytSelect([['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']], 'Privacy');
  privacy.value = x.privacy;
  const at = el('input', { type: 'datetime-local', 'aria-label': 'Schedule samay (IST)' });
  const list = ytSelect([['', 'Playlist chuno'], ...playlists.map((p) => [p.id, p.title])], 'Playlist');
  const result = el('div', { class: 'stack' });
  openSheet(x.title, el('div', { class: 'stack' },
    el('div', { class: 'row' }, seo, comments, ytButton('Khud edit karo', async () => out.replaceChildren(await ytEditForm(x.id)), '', 'edit')),
    ytButton('Dobara upload karo (nayi video banegi)', async () => {
      const r = await getJson('/yt/raw?video_id=' + encodeURIComponent(x.id));
      if (r.error) throw new Error(r.error);
      ytUploadSheet({ title: r.title, description: r.description, tags: r.tags.join(', '), short: x.short, oldId: x.id });
    }, '', 'repeat'),
    field('Privacy', privacy), ytButton('Privacy badlo', () => ytAct(result, 'youtube_set_privacy', { video_id: x.id, privacy: privacy.value })),
    field('Schedule (IST)', at), ytButton('Schedule karo', () => { if (!at.value) throw new Error('Tareekh aur samay chuno.'); return ytAct(result, 'youtube_schedule', { video_id: x.id, publish_at: at.value + ':00+05:30' }); }, '', 'calendar'),
    field('Playlist', list), ytButton('Playlist mein jodo', () => { if (!list.value) throw new Error('Playlist chuno.'); return ytAct(result, 'youtube_playlist_add', { playlist_id: list.value, video_id: x.id }); }, '', 'plus'),
    ytButton('Playlist se hatao', () => { if (!list.value) throw new Error('Playlist chuno.'); return ytAct(result, 'youtube_playlist_remove', { playlist_id: list.value, video_id: x.id }); }, '', 'x'),
    ytButton('Video delete (permanent)', () => ytAct(result, 'youtube_video_delete', { video_id: x.id }), 'bad', 'trash'),
    result, out));
}

function ytComment(c) {
  const reply = el('input', { placeholder: 'Reply likho', maxlength: '500', 'aria-label': 'Reply' });
  const result = el('div', { class: 'stack' });
  return el('section', { class: 'card' }, el('b', {}, c.author), el('div', { class: 'pre' }, c.text), el('div', { class: 'faint' }, `${c.likes} like · ${c.replies} reply · ${c.at}`), reply,
    el('div', { class: 'row' },
      ytButton('Reply', () => { if (!reply.value.trim()) throw new Error('Reply khali hai.'); return ytAct(result, 'youtube_reply', { comment_id: c.id, text: reply.value }); }, 'sm pri', 'send'),
      ytButton('Chhupao', () => ytAct(result, 'youtube_comment_moderate', { comment_id: c.id, action: 'hold' }), 'sm', 'lock'),
      ytButton('Delete', () => ytAct(result, 'youtube_comment_delete', { comment_id: c.id }), 'sm bad', 'trash')),
    result);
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
function ytSlide(x, w, h, scene, photo, progress) {
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1b1446'); g.addColorStop(1, '#05060a');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  if (photo) { ytCover(x, photo, w, h, 1 + 0.08 * progress); x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, w, h); }
  const size = Math.round(Math.min(w, h) * 0.085);
  x.font = `700 ${size}px Poppins, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
  const lines = ytWrap(x, scene.screen, w * 0.86);
  lines.forEach((l, i) => x.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.3));
  x.font = `500 ${Math.round(size * 0.5)}px Inter, sans-serif`;
  const sub = ytWrap(x, scene.voice, w * 0.86).slice(0, 4);
  sub.forEach((l, i) => x.fillText(l, w / 2, h * 0.84 + (i - (sub.length - 1) / 2) * size * 0.7));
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
async function ytRender(scenes, short, canvas, status) {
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
    for (const f of ytState.photos) photos.push(await createImageBitmap(f));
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
    ytSlide(x, w, h, scenes[0], photos[0], 0);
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
          ytSlide(x, w, h, scenes[i], photos.length ? photos[i % photos.length] : null, p);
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

function ytMakerCard() {
  const topic = el('input', { placeholder: 'jaise: 5 phone settings jo battery bachati hain', maxlength: '300', 'aria-label': 'Video topic' });
  const kind = ytSelect([['short', 'Short (9:16)'], ['video', 'Video (16:9)']], 'Video type');
  const script = el('textarea', { rows: '8', placeholder: 'Har line ek scene:  screen par text | bolne wali line', 'aria-label': 'Scenes' });
  const meta = el('div', { class: 'stack' });
  const photos = el('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Photos' });
  const music = el('input', { type: 'file', accept: 'audio/*', 'aria-label': 'Background music' });
  const canvas = el('canvas', { width: 720, height: 1280, hidden: true }); canvas.style.maxWidth = '260px';
  const status = el('div', { class: 'note', role: 'status' });
  const result = el('div', { class: 'stack' });
  const paintMeta = (b) => meta.replaceChildren(el('div', { class: 'faint' }, 'Upload ke liye:'), el('div', { class: 'pre' }, `${b.title}\n\n${b.description}\n\n${b.tags.join(', ')}`),
    btn('Title, description, tags copy', () => copyText(`${b.title}\n\n${b.description}\n\n${b.tags.join(', ')}`), 'sm', 'copy'));
  const write = ytButton('Script likho', async () => {
    const b = await ytPost('/yt/storyboard', { topic: topic.value, kind: kind.value });
    ytState.board = b;
    script.value = b.scenes.map((s) => `${s.screen} | ${s.voice}`).join('\n');
    paintMeta(b);
  }, 'pri', 'edit');
  const make = ytButton('Video banao', async () => {
    const scenes = ytSceneLines(script.value);
    if (!scenes.length) throw new Error('Pehle script likho.');
    ytState.photos = [...photos.files].slice(0, 12); ytState.music = music.files[0] || null;
    canvas.hidden = false; result.replaceChildren();
    const r = await ytRender(scenes, kind.value === 'short', canvas, status);
    canvas.hidden = true;
    status.textContent = r.silent ? `Video ban gayi, par ${r.silent} scene mein awaaz nahi aayi (voice limit ya Gemini key).` : 'Video ban gayi.';
    const url = URL.createObjectURL(r.blob);
    const player = el('video', { controls: true, src: url }); player.style.maxWidth = '100%'; player.style.maxHeight = '420px';
    const made = ytState.board || {};
    result.append(player, btn('YouTube par upload / schedule karo', () => ytUploadSheet({ file: r.blob, title: made.title, description: made.description, tags: (made.tags || []).join(', '), short: kind.value === 'short' }), 'pri', 'upload'), APP
      ? el('p', { class: 'dim' }, 'App ke andar video save nahi hoti, par yahin se upload kar sakte ho.')
      : el('a', { class: 'btn pri', href: url, download: `kira-video.${r.ext}` }, 'Download video'));
  }, '', 'video');
  if (ytState.board) paintMeta(ytState.board);
  return card('camera', 'Video banao (slides + KIRA ki awaaz)', [
    el('p', { class: 'dim' }, 'Faceless style video: bada text, aapki photos, KIRA ki awaaz. AI se asli footage nahi banta. Download karke YouTube par upload karo.'),
    field('Topic', topic), field('Type', kind), write, field('Scenes (badal sakte ho)', script),
    field('Photos (optional)', photos), field('Background music (optional, copyright-free hi)', music), make, status, canvas, result, meta,
  ]);
}

// ---------------------------------------------------------------- 4) thumbnail maker (1280x720)
function ytThumbCard(videos) {
  const text = el('input', { placeholder: 'max 4 shabd', maxlength: '40', 'aria-label': 'Thumbnail text' });
  const colour = ytSelect([['#ffe600', 'Peela'], ['#ffffff', 'Safed'], ['#ff3b3b', 'Laal'], ['#39ff88', 'Hara']], 'Text ka rang');
  const photo = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Thumbnail photo' });
  const canvas = el('canvas', { width: 1280, height: 720 }); canvas.style.width = '100%';
  const target = ytVideoPick(videos);
  let img = null;
  const paint = () => {
    const x = canvas.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1280, 720); g.addColorStop(0, '#3b1d8f'); g.addColorStop(1, '#0b0b14');
    x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
    if (img) ytCover(x, img, 1280, 720);
    const shade = x.createLinearGradient(0, 300, 0, 720); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.75)');
    x.fillStyle = shade; x.fillRect(0, 0, 1280, 720);
    x.font = '700 130px Poppins, sans-serif'; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.lineJoin = 'round'; x.lineWidth = 16; x.strokeStyle = '#000'; x.fillStyle = colour.value;
    const lines = ytWrap(x, text.value.toUpperCase(), 1160).slice(0, 3);
    lines.forEach((l, i) => { const y = 660 - (lines.length - 1 - i) * 150; x.strokeText(l, 60, y); x.fillText(l, 60, y); });
  };
  text.addEventListener('input', paint); colour.addEventListener('change', paint);
  photo.addEventListener('change', async () => { try { img = photo.files[0] ? await createImageBitmap(photo.files[0]) : null; paint(); } catch { toast('Ye photo nahi khuli', 'bad'); } });
  paint();
  const jpeg = () => { for (const q of [0.92, 0.8, 0.65, 0.5]) { const data = canvas.toDataURL('image/jpeg', q).split(',')[1]; if (data.length * 0.75 <= 2000000) return data; } throw new Error('Thumbnail 2 MB se badi hai.'); };
  const put = ytButton('Video par lagao', async () => {
    if (!target.value) throw new Error('Video chuno.');
    if (!(await confirmDialog('Ye thumbnail video par lagaun?', target.options[target.selectedIndex].text, 'Haan, lagao', false))) return;
    toast((await ytPost('/yt/thumbnail', { video_id: target.value, data: jpeg(), mime: 'image/jpeg' })).text);
  }, 'pri', 'upload');
  const save = APP ? null : btn('Download', () => canvas.toBlob((b) => downloadBlob(b, 'thumbnail.jpg'), 'image/jpeg', 0.92), '', 'download');
  return card('edit', 'Thumbnail maker', [canvas, field('Text', text), field('Rang', colour), field('Photo (optional)', photo), field('Video', target), el('div', { class: 'row' }, put, save)]);
}
