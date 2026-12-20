import { Hono } from 'hono';
import type { Env } from './types.ts';
import { safeEqual } from './security/auth.ts';
import { handleUpdate, notifyOwner, finishConnect } from './telegram.ts';
import { dispatch } from './cron.ts';
import { nowLine } from './lib/time.ts';
import { verifyHmac } from './security/hmac.ts';
import { handleStockHook } from './stockky/hook.ts';
import { appRoutes } from './app/routes.ts';
import { VERSION } from './version.ts';
import { alertBoss } from './alert.ts';
import { getSetting } from './db.ts';
import { mountIngest } from './ingest.ts';
import { finishConnect as finishInstagram } from './instagram/client.ts';
import { serveMedia } from './instagram/pool.ts';

const app = new Hono<{ Bindings: Env }>();

// Public health check: no secrets, no data.
app.get('/health', (c) => c.json({ ok: true, name: 'KIRA', version: VERSION, time: nowLine() }));

// v5.14: deep check for the GitHub watchdog (.github/workflows/watchdog.yml). Needs the WATCHDOG_KEY secret; without it the route does not exist.
app.get('/health/deep', async (c) => {
  const key = c.env.WATCHDOG_KEY;
  if (!key) return c.text('not found', 404);
  if (!(await safeEqual(c.req.header('x-watchdog-key') ?? '', key))) return c.text('forbidden', 403);
  try {
    const beat = Number((await getSetting(c.env, 'cron_beat')) ?? 0);
    const ageMin = beat ? Math.round((Date.now() - beat) / 60_000) : null;
    const aiDown = (await getSetting(c.env, 'alert_ai_down_open')) === '1';
    const cronOk = ageMin !== null && ageMin <= 20;
    return c.json({ ok: cronOk && !aiDown, db: true, cron_age_min: ageMin, cron_ok: cronOk, ai_down: aiDown, version: VERSION }, cronOk && !aiDown ? 200 : 503);
  } catch (e) { return c.json({ ok: false, db: false, error: String(e).slice(0, 120) }, 503); }
});

app.route('/app', appRoutes);
mountIngest(app); // v5.16: /ingest/jobs and /ingest/short for the GitHub pipelines (INGEST_KEY)

// v5.14: any crash inside a route is reported to Boss on Telegram (same problem: once every 30 minutes) and answered with a plain 500.
app.onError((e, c) => {
  console.error('route failed', c.req.path, String(e).slice(0, 300));
  try { c.executionCtx.waitUntil(alertBoss(c.env, 'worker_error', `Server error ${c.req.method} ${c.req.path}:\n${String(e).slice(0, 300)}`)); } catch { /* no execution context (tests) */ }
  return c.json({ ok: false, error: 'server error' }, 500);
});

// Telegram webhook: secret header + owner chat id (checked inside handleUpdate).
app.post('/telegram', async (c) => {
  const secret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
  if (!c.env.TELEGRAM_WEBHOOK_SECRET || !(await safeEqual(secret, c.env.TELEGRAM_WEBHOOK_SECRET))) {
    return c.text('forbidden', 403);
  }
  const update = await c.req.json().catch(() => null);
  if (update) c.executionCtx.waitUntil(handleUpdate(c.env, update).catch((e) => console.error('update failed', String(e).slice(0, 300))));
  return c.text('ok'); // answer fast so Telegram does not retry
});

// Signed push from Stockky's notification-scheduler. HMAC + timestamp window + replay table.
app.post('/hooks/stock', async (c) => {
  const secret = c.env.STOCK_WEBHOOK_SECRET;
  if (!secret) return c.text('not configured', 503);
  const body = await c.req.text();
  if (body.length > 8000) return c.text('too large', 413);
  const ts = c.req.header('x-kira-timestamp') ?? '', sig = c.req.header('x-kira-signature') ?? '';
  if (!(await verifyHmac(secret, ts, body, sig))) return c.text('forbidden', 403);
  const ins = await c.env.DB.prepare('INSERT OR IGNORE INTO seen_hooks(sig,ts) VALUES(?,?)').bind(sig.toLowerCase(), Date.now()).run();
  if ((ins.meta.changes ?? 0) === 1) c.executionCtx.waitUntil(handleStockHook(c.env, body).catch((e) => console.error('hook failed', String(e).slice(0, 200))));
  return c.text('ok');
});

// Google OAuth callback. State must match the one-time value we sent to the owner on Telegram.
app.get('/oauth/google/callback', async (c) => {
  const code = c.req.query('code') ?? '', state = c.req.query('state') ?? '';
  const page = (msg: string, status = 200) => c.html(`<meta name="viewport" content="width=device-width"><body style="font-family:system-ui;background:#05030a;color:#c9b8ff;display:grid;place-items:center;min-height:100vh"><h2>${msg}</h2>`, status as 200);
  if (!code || !state) return page('Galat request.', 400);
  try {
    if (!(await finishConnect(c.env, code, state))) return page('Link expire ho gaya ya galat hai. KIRA app > Settings > Google jodo dobara dabao.', 400);
    c.executionCtx.waitUntil(notifyOwner(c.env, 'Google connect ho gaya, Boss. Ab mail, calendar aur YouTube padh sakti hoon (likhne ki permission di ho to bhej bhi sakti hoon).'));
    return page('KIRA connected. Ab KIRA app par wapas jao.');
  } catch (e) {
    console.error('oauth failed', String(e).slice(0, 200));
    return page('Connect nahi ho paya. KIRA app > Settings > Google jodo dobara try karo.', 500);
  }
});

// Instagram login callback (v5.17). Same single-use state idea as Google; the code is exchanged here and only the encrypted token is kept.
app.get('/oauth/instagram/callback', async (c) => {
  const code = c.req.query('code') ?? '', state = c.req.query('state') ?? '';
  const page = (msg: string, status = 200) => c.html(`<meta name="viewport" content="width=device-width"><body style="font-family:system-ui;background:#05030a;color:#c9b8ff;display:grid;place-items:center;min-height:100vh;text-align:center;padding:16px"><h2>${msg}</h2>`, status as 200);
  if (c.req.query('error')) return page('Instagram login cancel ho gaya. KIRA dashboard > Instagram mein dobara try karo.', 400);
  if (!code || !state) return page('Galat request.', 400);
  try {
    if (!(await finishInstagram(c.env, code, state))) return page('Link expire ho gaya ya galat hai. KIRA dashboard > Instagram > "Instagram jodo" dobara dabao.', 400);
    c.executionCtx.waitUntil(notifyOwner(c.env, 'Instagram connect ho gaya, Boss. Ab dashboard ke Instagram tab se post schedule, comments aur numbers dekh sakti hoon.'));
    return page('Instagram connected. Ab KIRA par wapas jao.');
  } catch (e) {
    console.error('instagram oauth failed', String(e).slice(0, 200));
    return page('Connect nahi ho paya. KIRA dashboard > Instagram mein dobara try karo (ya token paste karo).', 500);
  }
});

// v5.18: Instagram downloads the photos/reels Boss sent on Telegram from here. The link is signed (HMAC) and expires in 3 days; without a valid signature it is a plain 404.
app.get('/igm/:file', (c) => serveMedia(c.env, c.req.param('file'), c.req.query('e') ?? '', c.req.query('s') ?? '', c.req.header('range') ?? null));

export default {
  fetch: app.fetch,
  scheduled: (_evt: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(dispatch(env).catch(async (e) => { console.error('cron failed', String(e).slice(0, 300)); await alertBoss(env, 'cron_failed', `Cron (5-minute kaam) fail hua:\n${String(e).slice(0, 300)}`); }));
  },
};
