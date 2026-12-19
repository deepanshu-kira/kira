'use strict';
// Instagram tab (v5.17). Loaded before dash.js; runs only when the tab is opened, so it can use dash.js helpers (el, card, btn, field, toast, getJson, send ...).
// Same safety rule as dash.js: Instagram text (captions, comments, usernames) is written by other people, so it goes in with textContent / .value only, never as markup.
// Changes made here (post, reply, hide, delete, switches) are Boss's own confirmed clicks. The password is never typed here: login happens on Meta's own page, or Boss pastes a token.

const igState = { kind: 'image', open: null };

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
const IG_STATUS = { queued: 'Line mein', creating: 'Tayyar ho rahi', processing: 'Instagram tayyar kar raha', publishing: 'Post ho rahi', published: 'Post ho gayi', failed: 'Fail', cancelled: 'Cancel' };

async function instagramTab(v) {
  const st = await getJson('/ig/status');
  if (st.error) return v.append(card('camera', 'Instagram', el('p', { class: 'dim' }, st.error)));
  if (!st.connected) return v.append(igConnectCard(st));

  const d = await getJson('/ig/overview');
  if (d.reconnect || (d.connected === false)) return v.append(igConnectCard({ ...st, connected: false, bad: true }));
  if (d.error) return v.append(card('camera', 'Instagram', [el('p', { class: 'dim' }, d.error), igButton('Dobara try karo', async () => openTab('Instagram', true), '', 'refresh')]));
  const refresh = () => openTab('Instagram', true);

  // ---- account + numbers
  const p = d.profile, ins = d.insights || {};
  v.append(card('camera', p ? '@' + p.username : 'Instagram', [
    p ? el('div', { class: 'faint' }, [p.name, p.bio].filter(Boolean).join(' · ')) : el('p', { class: 'dim' }, d.profile_error || 'Profile nahi mili.'),
    p ? el('div', { class: 'row' }, [igStat('Followers', p.followers), igStat('Following', p.follows), igStat('Posts', p.posts)]) : null,
    el('div', { class: 'lbl' }, 'Pichhle 7 din'),
    el('div', { class: 'row' }, [igStat('Reach', ins.reach), igStat('Views', ins.views), igStat('Interactions', ins.total_interactions), igStat('Engaged', ins.accounts_engaged)]),
    el('div', { class: 'faint' }, 'Data ' + ago(d.at) + ' ka hai. Chhote account (100 se kam followers) ke kuch numbers Instagram deta hi nahi.'),
    el('div', { class: 'row' }, [igButton('Refresh', async () => { await getJson('/ig/overview?fresh=1'); await refresh(); }, '', 'refresh')]),
  ], null, 'hl'));

  v.append(igComposer(refresh));
  v.append(await igQueueCard(refresh));
  v.append(igPostsCard(d.media || [], d.media_error, p ? p.username : ''));
  v.append(await igAutoCard(refresh));

  v.append(card('settings', 'Account', [
    el('p', { class: 'dim' }, 'KIRA ke paas sirf ek login token hai (encrypted). Instagram ka password KIRA ke paas kabhi nahi hota. Pura access hatana ho to Instagram app > Settings > Website permissions mein se bhi hata sakte ho.'),
    el('div', { class: 'row' }, [
      igButton('Dobara login (naya token)', async () => { await igStartLogin(); }, '', 'external'),
      igButton('Instagram hatao', async () => { if (!confirm('KIRA se Instagram hata dein? Schedule ki hui posts aur auto-reply ruk jayenge.')) return; await igPost('/ig/disconnect', {}); toast('Instagram hata diya.'); await refresh(); }, 'ghost', 'trash'),
    ]),
  ]));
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

// ---------------------------------------------------------------- compose + schedule
function igComposer(refresh) {
  const kind = el('select', { 'aria-label': 'Post ka type' }, [['image', 'Photo post'], ['reel', 'Reel (video)'], ['story', 'Story'], ['carousel', 'Carousel (2-10 photo/video)']].map(([k, t]) => el('option', { value: k }, t)));
  kind.value = igState.kind;
  kind.addEventListener('change', () => { igState.kind = kind.value; });
  const urls = el('textarea', { rows: '3', placeholder: 'https://.../photo.jpg\n(carousel: har link nayi line mein)', 'aria-label': 'Media links', spellcheck: 'false', autocapitalize: 'off' });
  const caption = el('textarea', { rows: '6', placeholder: 'Caption + hashtags (max 2200 akshar, 30 hashtags)', 'aria-label': 'Caption' });
  const count = el('div', { class: 'faint' }, '0 / 2200');
  caption.addEventListener('input', () => { count.textContent = `${caption.value.length} / 2200 · hashtags ${(caption.value.match(/#[\p{L}\p{N}_]+/gu) || []).length}/30`; });
  const topic = el('input', { placeholder: 'Caption ka topic (jaise: Kabir anime ka naya episode)', 'aria-label': 'Caption topic', maxlength: '300' });
  const drafts = el('div', { class: 'pre', hidden: true });
  const when = el('input', { type: 'datetime-local', 'aria-label': 'Kab post karni hai' });
  const feed = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Reel feed mein bhi dikhao' });
  const status = el('div', { class: 'dim' });
  return card('plus', 'Nayi post / Reel', [
    el('p', { class: 'dim' }, 'Instagram file khud download karta hai, isliye photo/video ka public https link chahiye (apna server, Drive/Dropbox direct link, GitHub raw ...). Reel ke liye .mp4/.mov. Seedha upload baad mein jod sakte hain.'),
    field('Type', kind), field('Media link(s)', urls), field('Caption', caption), count,
    el('div', { class: 'two' }, [field('AI se caption idea', topic), el('div', { class: 'row' }, [igButton('Caption likho', async () => {
      const r = await igPost('/ig/caption', { topic: topic.value, kind: kind.value === 'reel' ? 'reel' : 'post' });
      drafts.hidden = false; drafts.textContent = r.text; toast('Caption ideas neeche hain. Pasand wala upar caption box mein daalo.');
    }, 'ghost', 'zap')])]),
    drafts,
    field('Kab (khali = abhi)', when),
    el('label', { class: 'row' }, feed, el('span', {}, 'Reel ko main feed mein bhi dikhao')),
    status,
    el('div', { class: 'row' }, [igButton('Post karo', async () => {
      const text = caption.value.trim();
      if (!confirm(`${kind.value.toUpperCase()} ${when.value ? 'schedule' : 'ABHI post'} karni hai?\n\n${text.slice(0, 300) || '(caption khali)'}\n\nYe sabko dikhegi.`)) return;
      const r = await igPost('/ig/post', { kind: kind.value, urls: urls.value, caption: text, when: when.value ? new Date(when.value).toISOString() : '', share_to_feed: feed.checked, confirm: true });
      status.textContent = r.message + (r.permalink ? ' ' + r.permalink : '');
      toast(r.message, r.ok ? undefined : 'bad');
      if (r.ok) { urls.value = ''; caption.value = ''; count.textContent = '0 / 2200'; await refresh(); }
    }, 'pri', 'check')]),
  ]);
}

async function igQueueCard(refresh) {
  const d = await getJson('/ig/posts');
  const items = d.items || [];
  if (d.error || !items.length) return card('calendar', 'Queue', el('p', { class: 'dim' }, d.error || 'Koi schedule ki hui post nahi hai.'));
  return card('calendar', 'Queue aur history', el('div', { class: 'list' }, items.map((p) => {
    const link = igSafeLink(p.permalink);
    return el('div', { class: 'li' }, el('div', { class: 'body' },
      el('div', {}, el('span', { class: 'pill ' + (p.status === 'published' ? 'ok' : p.status === 'failed' ? 'bad' : '') }, IG_STATUS[p.status] || p.status), ' ', p.kind, ' · ', when(p.run_at)),
      el('div', { class: 'faint' }, (p.caption || '').slice(0, 120)),
      p.error ? el('div', { class: 'faint' }, p.error) : null,
      el('div', { class: 'row' }, [
        link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Instagram par dekho') : null,
        p.status === 'queued' ? igButton('Cancel', async () => { await igPost('/ig/post-cancel', { id: p.id }); toast('Cancel kar di.'); await refresh(); }, 'ghost', 'x') : null,
      ])));
  })));
}

// ---------------------------------------------------------------- recent posts, numbers, comments
function igPostsCard(media, err, own) {
  const box = el('div', { class: 'list' });
  if (!media.length) box.append(el('p', { class: 'dim' }, err || 'Abhi koi post nahi mili.'));
  for (const m of media) {
    const img = igSafeImg(m.thumb || (m.type === 'IMAGE' || m.type === 'CAROUSEL_ALBUM' ? m.url : ''));
    const link = igSafeLink(m.link);
    const out = el('div', { class: 'pre', hidden: true });
    const cm = el('div', { class: 'stack', hidden: true });
    box.append(el('div', { class: 'li' }, el('div', { class: 'body' },
      el('div', { class: 'row' }, [img ? el('img', { src: img, alt: '', width: '56', height: '56', loading: 'lazy', referrerpolicy: 'no-referrer', style: 'border-radius:8px;object-fit:cover' }) : null,
        el('div', {}, el('div', {}, (m.caption || '(bina caption)').slice(0, 110)), el('div', { class: 'faint' }, `${m.product || m.type} · ${when(m.ts)} · ${igNum(m.likes)} like · ${igNum(m.comments)} comment`))]),
      el('div', { class: 'row' }, [
        igButton('Numbers', async () => { const r = await send('/ig/insights?media_id=' + encodeURIComponent(m.id), 'GET'); const i = r.insights || {}; out.hidden = false; out.textContent = Object.keys(i).length ? Object.entries(i).map(([k, x]) => `${k}: ${igNum(x)}`).join('\n') : (r.error || 'Is post ke numbers abhi nahi aaye.'); }, 'ghost', 'chart'),
        igButton('Comments', async () => { cm.hidden = !cm.hidden; if (!cm.hidden && !cm.childNodes.length) await igLoadComments(cm, m.id); }, 'ghost', 'chat'),
        link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Kholo') : null,
      ]), out, cm)));
  }
  return card('video', 'Latest posts', box, null);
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
  return card('zap', 'Automatic comment reply', [
    el('p', { class: 'dim' }, 'Har 15 minute mein KIRA naye comments dekhti hai (latest 5 posts). Jis comment mein tumhare rule ka shabd mile, usko tumhara likha jawab milta hai. AI nahi chalta, sirf tumhare rules. Pehle se purane comments par reply nahi jata.'),
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'Rules se auto-reply'), el('div', { class: 'faint' }, `Roz ki limit ${a.cap} reply (spam jaisa na dikhe isliye)`)), igSwitch(a.reply, async (on) => { await igPost('/ig/auto', { what: 'reply', on }); })),
    el('div', { class: 'li' }, el('div', { class: 'body' }, el('b', {}, 'Spam comment chhupao'), el('div', { class: 'faint' }, 'Link, "DM me", "earn money" jaise comments hide honge (delete nahi, wapas dikha sakte ho)')), igSwitch(a.hide, async (on) => { await igPost('/ig/auto', { what: 'hide', on }); })),
    el('div', { class: 'lbl' }, `Rules (${rules.length}/30)`),
    rules.length ? el('div', { class: 'list' }, rules.map((r) => el('div', { class: 'li' }, el('div', { class: 'body' },
      el('div', {}, el('b', {}, r.words)), el('div', { class: 'faint' }, r.reply), el('div', { class: 'faint' }, `${r.hits} baar chala`)),
      igSwitch(!!r.active, async (on) => { await igPost('/ig/rule-act', { id: r.id, action: on ? 'on' : 'off' }); }),
      igButton('Hatao', async () => { if (!confirm('Ye rule hatayein?')) return; await igPost('/ig/rule-act', { id: r.id, action: 'delete' }); await refresh(); }, 'ghost', 'trash')))) : el('p', { class: 'dim' }, 'Abhi koi rule nahi.'),
    field('Naya rule: ye shabd aaye to (comma se alag)', words), field('Ye jawab do ({name} = @username, " | " se kai jawab, ek random)', reply),
    el('div', { class: 'row' }, [
      igButton('Rule jodo', async () => { await igPost('/ig/rule-add', { words: words.value, reply: reply.value }); toast('Rule jud gaya.'); await refresh(); }, 'pri', 'plus'),
      igButton('Abhi comments check karo', async () => { const r = await igPost('/ig/auto-run', {}); toast(`${r.checked} naye comment dekhe, ${r.replied} reply, ${r.hidden} chhupaye.`); }, 'ghost', 'refresh'),
    ]),
  ]);
}