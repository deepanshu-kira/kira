import type { Hono } from 'hono';
import type { Env } from '../types.ts';
import { audit, isStopped } from '../db.ts';
import { friendlyError, ToolRefusal } from '../tools/errors.ts';
import { AIUnavailable } from '../ai/provider.ts';
import { executeTool } from '../tools/exec.ts';
import { disconnect, igOauthReady, igStatus, IgError, IgNotConnected, saveToken, startConnect } from '../instagram/client.ts';
import { igAccountInsights, igCacheClear, igCached, igComments, igDeleteComment, igHide, igMedia, igMediaInsights, igProfile, igReply, isCommentId } from '../instagram/api.ts';
import { cancelPost, listPosts, postNow, queuePost } from '../instagram/posts.ts';
import { addRule, autoSettings, deleteRule, listRules, runAutoReply, setAuto, setRuleActive } from '../instagram/auto.ts';
import { parseWhen, splitUrls } from '../tools/instagram.ts';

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
  app.get('/ig/posts', async (c) => (c.req.query('locked') === '1' ? c.json({ error: LOCKED_MSG }, 403) : c.json({ items: await listPosts(c.env, 15) })));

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
    return (await cancelPost(c.env, id)) ? c.json({ ok: true }) : c.json({ error: 'Ye post cancel nahi ho sakti (shuru ho chuki hai ya pehle hi cancel).' }, 409);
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
}