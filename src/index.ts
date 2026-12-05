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

const app = new Hono<{ Bindings: Env }>();

// Public health check: no secrets, no data.
app.get('/health', (c) => c.json({ ok: true, name: 'KIRA', version: VERSION, time: nowLine() }));

app.route('/app', appRoutes);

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

export default {
  fetch: app.fetch,
  scheduled: (_evt: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(dispatch(env).catch((e) => console.error('cron failed', String(e).slice(0, 300))));
  },
};
