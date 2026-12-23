import { ldReady, luckyEntry, luckyManage, luckySaveSettings, luckyMakeCard, luckyMakeReel, luckyNow, luckyRedraw, luckySetReel, luckyView, setLuckyOn } from '../instagram/luckydraw.ts';
import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { friendlyError, ToolRefusal } from '../tools/errors.ts';
import { AIUnavailable } from '../ai/provider.ts';
import { executeTool } from '../tools/exec.ts';
import { disconnect, igOauthReady, igStatus, IgError, IgNotConnected, saveToken, startConnect } from '../instagram/client.ts';
import { igAccountInsights, igCacheClear, igCached, igComments, igDeleteComment, igHide, igMedia, igMediaInsights, igProfile, igReply, isCommentId } from '../instagram/api.ts';
import { cancelPost, editQueued, getPost, listPosts, postNow, queuePost, retryable, retryPost } from '../instagram/posts.ts';
import { addRule, autoSettings, deleteRule, editRule, listRules, runAutoReply, setAuto, setRuleActive, testComment } from '../instagram/auto.ts';
import { parseWhen, splitUrls } from '../tools/instagram.ts';
import { dailyHistory, dailyView, postOneNow, setBrand, setDailyCounts, setDailyOn, setDailyTimes, setDays, setFooter, setPause, setSite, setAutogen, skipSlot, skipToday, unskipSlot } from '../instagram/daily.ts';
import { addPoolUrl, deletePool, getPoolItem, listPool, pinPool, setPoolNote, unpinPool, videoNotes, type PoolItem } from '../instagram/pool.ts';
import { isRepeat } from '../instagram/unique.ts';
import { research } from '../instagram/research.ts';
import { clearManual, isManualKind, manualState, previewPath, triggerManual, MANUAL_KINDS } from '../instagram/manual.ts';
import { dispatchConfigured } from '../shorts/dispatch.ts';

// v5.17 Instagram tab of the dashboard. Every route needs the device token (set in routes.ts) and, for anything that changes Instagram, an unlocked phone.
// Changes made by Boss's own click in the dashboard (he reads the exact text on screen, confirm:true) run at once; the same changes asked for by the AI are approval cards (src/tools/instagram.ts).
type App = Hono<{ Bindings: Env; Variables: { dev: string } }>;
const LOCKED_MSG = 'Phone lock hai. Unlock karke dobara try karo.';
const AI_DOWN = 'AI abhi available nahi hai, thodi der baad try karo.';
const json = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) ?? {};
const fail = (c: any, e: unknown, fallback: string) => {
  if (e instanceof IgNotConnected) return c.json({ error: friendlyError(e), reconnect: true }, 409);
  return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? fallback) }, e instanceof ToolRefusal || e instanceof IgError ? 422 : 502);
};
const idOf = (x: unknown): number | null => (Number.isSafeInteger(Number(x)) && Number(x) > 0 ? Number(x) : null);

export function mountInstagram(app: App): void {
  app.get('/ig/status', async (c) => {
    const st = await igStatus(c.env);
    // the account name and numbers are shown by /ig/overview; this is only what the connect card needs
    return c.json({ oauth: st.oauth, paste: st.paste, connected: st.connected, bad: st.bad, username: st.username, since: st.since, exp: st.exp });
  });

  // The login link. Opening it is Boss's own click; Meta's page does the password / 2-step login, KIRA never sees the password.
  app.post('/ig/connect-start', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (!igOauthReady(c.env)) return c.json({ error: 'Login button ke liye META_APP_ID, META_APP_SECRET aur TOKEN_ENC_KEY secrets chahiye. docs/INSTAGRAM.md dekho. Abhi token paste karke bhi jod sakte ho.' }, 422);
    try { return c.json({ url: await startConnect(c.env) }); } catch (e) { return fail(c, e, 'Login link nahi ban paya.'); }
  });

  // Fallback / quickest start: a token made in Meta App Dashboard > Instagram > Generate token. Checked with Meta before it is kept (encrypted).
  app.post('/ig/token', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (!c.env.TOKEN_ENC_KEY) return c.json({ error: 'TOKEN_ENC_KEY secret set nahi hai, isliye token safe nahi rakh sakti.' }, 422);
    try {
      const r = await saveToken(c.env, String(b.token ?? ''), 0, String(b.account_id ?? ''));
      igCacheClear(c.env);
      return c.json({ ok: true, username: r.username });
    } catch (e) { return fail(c, e, 'Token check nahi ho paya.'); }
  });

  app.post('/ig/disconnect', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    await disconnect(c.env); igCacheClear(c.env);
    return c.json({ ok: true });
  });

  // profile + newest posts + 7 day numbers for the first screen; kept 45 s, "fresh=1" skips the keep
  app.get('/ig/overview', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const st = await igStatus(c.env);
    if (!st.connected) return c.json({ connected: false, bad: st.bad });
    if (c.req.query('fresh') === '1') igCacheClear(c.env);
    try {
      const out = await igCached(c.env, 'overview', 45_000, async () => {
        const [p, m, i] = await Promise.allSettled([igProfile(c.env), igMedia(c.env, 18), igAccountInsights(c.env, 7)]);
        if (p.status === 'rejected' && p.reason instanceof IgNotConnected) throw p.reason;
        const err = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? (friendlyError(r.reason) ?? 'nahi mila') : null);
        return { profile: p.status === 'fulfilled' ? p.value : null, profile_error: err(p), media: m.status === 'fulfilled' ? m.value : [], media_error: err(m), insights: i.status === 'fulfilled' ? i.value : {}, at: Date.now() };
      });
      if (out.profile_error) igCacheClear(c.env);
      return c.json({ connected: true, ...out });
    } catch (e) { return fail(c, e, 'Instagram ka data nahi mila.'); }
  });

  app.get('/ig/insights', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    try { return c.json({ insights: await igMediaInsights(c.env, String(c.req.query('media_id') ?? '')) }); } catch (e) { return fail(c, e, 'Post ke numbers nahi mile.'); }
  });

  app.get('/ig/comments', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const id = String(c.req.query('media_id') ?? '');
    if (!/^\d{5,25}$/.test(id)) return c.json({ error: 'post id galat hai' }, 400);
    try { return c.json({ items: await igComments(c.env, id, (await igStatus(c.env)).username, 40) }); } catch (e) { return fail(c, e, 'Comments nahi mile.'); }
  });

  // Boss's own click on Reply / Hide / Delete in the comment list (the text is on screen, no AI in between)
  app.post('/ig/comment-act', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    if (!isCommentId(b.comment_id)) return c.json({ error: 'Comment id galat hai.' }, 400);
    try {
      const act = String(b.action);
      if (act === 'reply') { const t = String(b.text ?? '').trim(); if (!t || t.length > 600) return c.json({ error: 'Reply 1 se 600 akshar ka chahiye.' }, 400); await igReply(c.env, b.comment_id, t); }
      else if (act === 'hide' || act === 'show') await igHide(c.env, b.comment_id, act === 'hide');
      else if (act === 'delete') await igDeleteComment(c.env, b.comment_id);
      else return c.json({ error: 'action galat hai' }, 400);
      await audit(c.env, 'instagram_comment', 'L2', 'ok', `owner-click ${act}`);
      return c.json({ ok: true });
    } catch (e) { return fail(c, e, 'Ye kaam nahi ho paya.'); }
  });

  // queue + schedule. Boss confirms the exact text on screen (confirm:true); "now" posts straight away.
  app.get('/ig/posts', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const items = await listPosts(c.env, Math.min(50, Number(c.req.query('limit')) || 25));
    return c.json({ items: items.map((p) => ({ ...p, retry: retryable(p) })) });
  });

  app.post('/ig/post', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Post confirm nahi hui.' }, 400);
    if (!(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
    try {
      const runAt = parseWhen(b.when);
      const id = await queuePost(c.env, { kind: String(b.kind ?? ''), urls: splitUrls(b.urls), caption: String(b.caption ?? ''), shareToFeed: b.share_to_feed !== false, runAt });
      await audit(c.env, 'instagram_post', 'L2', 'queued', `owner-click #${id} ${String(b.kind)}`);
      if (runAt > Date.now() + 120_000) return c.json({ ok: true, id, status: 'queued', message: 'Schedule ho gayi.' });
      const p = await postNow(c.env, id);
      igCacheClear(c.env);
      return c.json({ ok: p?.status !== 'failed', id, status: p?.status ?? 'queued', permalink: p?.permalink ?? '', message: p?.status === 'published' ? 'Post live ho gayi.' : p?.status === 'failed' ? (p.error ?? 'Post nahi ja payi.') : 'Instagram post tayyar kar raha hai. Live hote hi Telegram par bata dungi.' });
    } catch (e) { return fail(c, e, 'Post queue nahi ho payi.'); }
  });

  app.post('/ig/post-cancel', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    return (await cancelPost(c.env, id, Date.now(), b.redo === true)) ? c.json({ ok: true }) : c.json({ error: 'Ye post cancel nahi ho sakti (shuru ho chuki hai ya pehle hi cancel).' }, 409);
  });

  // AI caption draft (no posting)
  app.post('/ig/caption', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const topic = String(b.topic ?? '').trim().slice(0, 300);
    if (!topic) return c.json({ error: 'Topic likho.' }, 400);
    try {
      const r = await executeTool(c.env, 'instagram_caption', { topic, kind: b.kind === 'reel' ? 'reel' : 'post' }, 'owner', { locked: false });
      return r.ok ? c.json({ text: r.text }) : c.json({ error: r.text }, 422);
    } catch (e) { return fail(c, e, 'Caption nahi bana.'); }
  });

  // auto replies
  app.get('/ig/auto', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const [s, rules] = await Promise.all([autoSettings(c.env), listRules(c.env)]);
    return c.json({ reply: s.reply, hide: s.hide, cap: s.cap, rules });
  });
  app.post('/ig/auto', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const what = String(b.what);
    if (what !== 'reply' && what !== 'hide') return c.json({ error: 'what galat hai' }, 400);
    if (b.on === true && !(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
    await setAuto(c.env, what, b.on === true);
    return c.json({ ok: true });
  });
  app.post('/ig/rule-add', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    try { return c.json({ ok: true, id: await addRule(c.env, String(b.words ?? ''), String(b.reply ?? '')) }); } catch (e) { return c.json({ error: String((e as Error).message).slice(0, 150) }, 422); }
  });
  app.post('/ig/rule-act', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    if (b.action === 'delete') { await deleteRule(c.env, id); return c.json({ ok: true }); }
    if (b.action === 'on' || b.action === 'off') { await setRuleActive(c.env, id, b.action === 'on'); return c.json({ ok: true }); }
    return c.json({ error: 'action galat hai' }, 400);
  });
  // "Abhi check karo": one pass now instead of waiting up to 15 minutes
  app.post('/ig/auto-run', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    try {
      const st = await igStatus(c.env);
      if (!st.connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
      const r = await runAutoReply(c.env, st.username, Date.now(), true);
      return c.json({ ok: true, ...r });
    } catch (e) { return fail(c, e, 'Check nahi ho paya.'); }
  });
  // ---- v5.18 daily autopilot card. Turning it ON, "post one now" and every change are Boss's own click (confirm:true) on an unlocked phone.
  app.get('/ig/daily', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const [v, items] = await Promise.all([dailyView(c.env), listPool(c.env, 'new', 20)]);
    // dup: a waiting reel that says the same as a posted one, or as one ahead of it in the line
    const seen = await videoNotes(c.env, true);
    const dup = (i: PoolItem): boolean => { if (i.kind !== 'video') return false; const d = isRepeat(i.note, seen); seen.push(i.note); return d; };
    return c.json({ ...v, pool: items.map((i) => ({ id: i.id, kind: i.kind, src: i.src, note: i.note, at: i.created_at, pinned: i.used_at > 0, dup: dup(i) })) });
  });
  app.post('/ig/daily-set', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    try {
      if (b.on === true) {
        if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
        if (!(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
      }
      if (typeof b.on === 'boolean') await setDailyOn(c.env, b.on);
      if (typeof b.autogen === 'boolean') await setAutogen(c.env, b.autogen);
      await setDailyCounts(c.env, b.photos, b.reels);
      if (typeof b.photo_times === 'string') await setDailyTimes(c.env, 'photo', b.photo_times);
      if (typeof b.reel_times === 'string') await setDailyTimes(c.env, 'reel', b.reel_times);
      if (typeof b.brand === 'string') await setBrand(c.env, b.brand);
      if (b.days !== undefined) await setDays(c.env, b.days);
      if (b.pause_hours !== undefined) await setPause(c.env, Number(b.pause_hours));
      if (typeof b.footer === 'string') await setFooter(c.env, b.footer);
      if (typeof b.site === 'string') await setSite(c.env, b.site);
      return c.json({ ok: true });
    } catch (e) { return c.json({ error: String((e as Error).message ?? e).slice(0, 200) }, 422); }
  });
  app.post('/ig/pool-add', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    try { return c.json({ ok: true, ...(await addPoolUrl(c.env, String(b.url ?? '').trim(), String(b.note ?? ''))) }); } catch (e) { return c.json({ error: String((e as Error).message ?? e).slice(0, 200) }, 422); }
  });
  app.post('/ig/pool-del', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    return id && (await deletePool(c.env, id)) ? c.json({ ok: true }) : c.json({ error: 'Ye item hata nahi sakte (post ho chuka ya mila nahi).' }, 409);
  });
  app.post('/ig/daily-now', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    if (!(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
    try {
      const kind = b.kind === 'reel' ? 'reel' : 'image';
      // v5.22: "Abhi post karo" on one specific item (the one Boss just made and looked at). It goes to the front, then the normal path posts it.
      if (b.pool_id !== undefined) {
        const id = idOf(b.pool_id), it = id ? await getPoolItem(c.env, id) : null;
        if (!it || it.status !== 'new' || it.kind !== (kind === 'reel' ? 'video' : 'image')) return c.json({ error: 'Ye item ab pool mein waiting nahi hai.' }, 409);
        await pinPool(c.env, it.id);
      }
      const text = await postOneNow(c.env, kind); igCacheClear(c.env); return c.json({ ok: true, text });
    } catch (e) { return fail(c, e, 'Post nahi ho payi.'); }
  });

  // ---- v5.24 weekly lucky draw. Turning it ON, "draw now", redraw and every "banao" are Boss's own click (confirm:true) on an unlocked phone. The AI has no tool for any of this.
  app.get('/ig/lucky', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    return c.json({ ...(await luckyView(c.env)), now: Date.now() });
  });
  // settings + entry list from the website (names and phone numbers: unlocked phone only)
  app.get('/ig/lucky-manage', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    try { return c.json(await luckyManage(c.env, idOf(c.req.query('draw')) ?? undefined)); }
    catch (e) { return c.json({ error: String((e as Error).message ?? e).slice(0, 200) }, 422); }
  });
  app.post('/ig/lucky-set', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    if (b.on === true) {
      if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
      if (!ldReady(c.env)) return c.json({ error: 'SCALEARA_KEY secret set nahi hai (docs/LUCKY_DRAW.md).' }, 409);
      if (!(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
    }
    await setLuckyOn(c.env, b.on === true);
    return c.json({ ok: true });
  });
  const luckyDo = (name: string, fn: (env: Env, b: Record<string, unknown>) => Promise<string>) => app.post(name, async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    try { return c.json({ ok: true, text: await fn(c.env, b) }); } catch (e) { return c.json({ error: String((e as Error).message ?? e).slice(0, 200) }, 422); }
  });
  luckyDo('/ig/lucky-settings', (env, b) => luckySaveSettings(env, b));
  luckyDo('/ig/lucky-entry', async (env, b) => {
    const id = idOf(b.id);
    if (!id || (b.act !== 'block' && b.act !== 'unblock')) throw new Error('Entry galat hai.');
    return luckyEntry(env, id, b.act);
  });
  luckyDo('/ig/lucky-now', (env) => luckyNow(env));
  luckyDo('/ig/lucky-redraw', (env) => luckyRedraw(env));
  luckyDo('/ig/lucky-reel-link', (env, b) => luckySetReel(env, String(b.url ?? '').trim()));
  luckyDo('/ig/lucky-make', async (env, b) => (b.kind === 'card' ? await luckyMakeCard(env) : await luckyMakeReel(env)).message);

  // ---- v5.22 "Photo banao" / "Reel banao": Boss's own click starts ONE item on the GitHub pipeline. Nothing is posted by these routes.
  app.get('/ig/manual-status', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const [photo, reel] = await Promise.all(MANUAL_KINDS.map((k) => manualState(c.env, k)));
    return c.json({ configured: dispatchConfigured(c.env) && (c.env.INGEST_KEY ?? '').length >= 16, photo, reel, now: Date.now() });
  });
  app.post('/ig/manual-make', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    if (!isManualKind(b.kind)) return c.json({ error: 'kind galat hai' }, 400);
    const r = await triggerManual(c.env, b.kind, b.topic, Date.now(), b.format, b.like);
    return r.ok ? c.json(r) : c.json({ ok: false, error: r.message }, 409);
  });
  app.get('/ig/research', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    return c.json({ text: await research(c.env) });
  });
  app.post('/ig/manual-clear', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (!isManualKind(b.kind)) return c.json({ error: 'kind galat hai' }, 400);
    await clearManual(c.env, b.kind);
    return c.json({ ok: true });
  });
  app.get('/ig/pool-preview', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(c.req.query('id'));
    const p = id ? await previewPath(c.env, id).catch(() => null) : null;
    return p ? c.json(p) : c.json({ error: 'Is item ka preview nahi hai.' }, 404);
  });

  // ---- v5.21 more control. Every change is Boss's own click on an unlocked phone; the AI has no tool for any of these.
  // Edit the caption / time of a post that is still waiting in the queue.
  app.post('/ig/post-edit', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    try {
      const patch: { caption?: string; runAt?: number } = {};
      if (typeof b.caption === 'string') patch.caption = b.caption;
      if (b.when !== undefined && String(b.when).trim()) patch.runAt = parseWhen(b.when);
      if (!(await editQueued(c.env, id, patch))) return c.json({ error: 'Ye post ab queue mein nahi hai (shuru ho chuki ya cancel).' }, 409);
      await audit(c.env, 'instagram_post', 'L2', 'edited', `owner-click #${id}`);
      return c.json({ ok: true, post: await getPost(c.env, id) });
    } catch (e) { return fail(c, e, 'Post badal nahi payi.'); }
  });
  // "Abhi post karo" for a post that is waiting in the queue.
  app.post('/ig/post-now', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    if (!(await igStatus(c.env)).connected) return c.json({ error: friendlyError(new IgNotConnected()) }, 409);
    try {
      if (!(await editQueued(c.env, id, { runAt: Date.now() }))) return c.json({ error: 'Ye post ab queue mein nahi hai.' }, 409);
      await audit(c.env, 'instagram_post', 'L2', 'queued', `owner-click now #${id}`);
      const p = await postNow(c.env, id);
      igCacheClear(c.env);
      return c.json({ ok: p?.status !== 'failed', status: p?.status ?? 'queued', permalink: p?.permalink ?? '', message: p?.status === 'published' ? 'Post live ho gayi.' : p?.status === 'failed' ? (p.error ?? 'Post nahi ja payi.') : 'Instagram post tayyar kar raha hai. Live hote hi Telegram par bata dungi.' });
    } catch (e) { return fail(c, e, 'Post nahi ho payi.'); }
  });
  // A post that failed BEFORE anything was published can be tried again. One that may already be live is never retried (it could post twice).
  app.post('/ig/post-retry', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    if (!(await retryPost(c.env, id))) return c.json({ error: 'Ye post dobara nahi ho sakti. Pehle Instagram app mein dekho ki wo chali gayi ya nahi.' }, 409);
    await audit(c.env, 'instagram_post', 'L2', 'retry', `owner-click #${id}`);
    return c.json({ ok: true, message: 'Dobara line mein daal di. Agle 5 minute mein jayegi.' });
  });
  // Pool: "pehle ye" (pin) and Boss's own topic note for one waiting item.
  app.post('/ig/pool-pin', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    const ok = b.on === false ? await unpinPool(c.env, id) : await pinPool(c.env, id);
    return ok ? c.json({ ok: true }) : c.json({ error: 'Ye item ab waiting mein nahi hai.' }, 409);
  });
  app.post('/ig/pool-note', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    return (await setPoolNote(c.env, id, String(b.note ?? ''))) ? c.json({ ok: true }) : c.json({ error: 'Ye item ab waiting mein nahi hai.' }, 409);
  });
  // Autopilot slots: skip one planned slot of today (or all that are left), or take a skip back.
  app.post('/ig/daily-slot', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    if (b.confirm !== true) return c.json({ error: 'Confirm nahi hua.' }, 400);
    const act = String(b.action);
    if (act === 'skip_today') return c.json({ ok: true, skipped: await skipToday(c.env) });
    const slot = String(b.slot ?? '');
    if (!/^[pr]\d$/.test(slot)) return c.json({ error: 'slot galat hai' }, 400);
    if (act === 'skip') return (await skipSlot(c.env, slot)) ? c.json({ ok: true }) : c.json({ error: 'Ye slot skip nahi ho sakta (pehle se ban chuka ya mila nahi).' }, 409);
    if (act === 'unskip') return (await unskipSlot(c.env, slot)) ? c.json({ ok: true }) : c.json({ error: 'Is slot ka skip wapas nahi ho sakta.' }, 409);
    return c.json({ error: 'action galat hai' }, 400);
  });
  app.get('/ig/daily-history', async (c) => {
    if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
    return c.json({ items: await dailyHistory(c.env, Number(c.req.query('days')) || 7) });
  });
  // Rules: test a comment against the rules (nothing is sent), and edit a rule.
  app.post('/ig/rule-test', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const text = String(b.text ?? '').trim();
    if (!text) return c.json({ error: 'Test ke liye ek comment likho.' }, 400);
    const [rules, s] = await Promise.all([listRules(c.env), autoSettings(c.env)]);
    return c.json({ ok: true, ...testComment(text, rules, s.hide) });
  });
  app.post('/ig/rule-edit', async (c) => {
    const b = await json(c);
    if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
    const id = idOf(b.id);
    if (!id) return c.json({ error: 'id galat hai' }, 400);
    try { return (await editRule(c.env, id, String(b.words ?? ''), String(b.reply ?? ''))) ? c.json({ ok: true }) : c.json({ error: 'Rule nahi mila.' }, 404); } catch (e) { return c.json({ error: String((e as Error).message).slice(0, 150) }, 422); }
  });
}
