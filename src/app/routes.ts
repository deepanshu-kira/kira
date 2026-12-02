import { Hono } from 'hono';
import type { Env } from '../types.ts';
import { audit, getSetting, getUsage, isStopped, setSetting } from '../db.ts';
import { authDevice, listDevices, redeemPairCode, revokeDevice } from './devices.ts';
import { claimOutbox, finishOutbox } from './outbox.ts';
import { incomingWhatsApp } from './wa.ts';
import { saveMeeting } from './meeting.ts';
import { buildBackup, restoreBackup } from './backup.ts';
import { handleText } from '../brain/agent.ts';
import { approvePending, listPending, rejectPending, executeTool } from '../tools/exec.ts';
import { addFact, deleteFact, listFacts } from '../memory/memory.ts';
import { unreadMails } from '../google/gmail.ts';
import { friendlyError } from '../tools/errors.ts';
import { mintLiveToken, liveTool } from './live.ts';
import { healthReport } from './health.ts';
import { askAboutMedia } from '../ai/vision.ts';
import { summarizeShared } from '../ai/share.ts';
import { AIUnavailable } from '../ai/provider.ts';
import { stockCommand } from '../stockky/commands.ts';
import { getQuiet, describeQuiet } from '../friday/notify.ts';
import { isConnected, writeEnabled } from '../google/client.ts';
import { formatIST } from '../lib/time.ts';

type Vars = { Bindings: Env; Variables: { dev: string } };
export const appRoutes = new Hono<Vars>();

const LOCKED_MSG = 'Phone lock hai. Unlock karke dobara try karo.';
const json = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) ?? {};

// Pairing is the only route without a device token. It is rate-limited inside redeemPairCode (5 wrong codes lock it for 10 minutes).
appRoutes.post('/pair', async (c) => {
  const b = await json(c);
  const token = await redeemPairCode(c.env, String(b.code ?? ''), String(b.name ?? 'phone'));
  return token ? c.json({ token }) : c.json({ error: 'code galat, expire, ya pairing abhi band hai' }, 403);
});

appRoutes.use('*', async (c, next) => {
  const dev = await authDevice(c.env, c.req.header('authorization'));
  if (!dev) return c.json({ error: 'unauthorized' }, 401);
  c.set('dev', dev);
  await next();
});

appRoutes.get('/state', async (c) => {
  const env = c.env;
  const reminders = await env.DB.prepare('SELECT id,text,due_at FROM reminders WHERE done=0 ORDER BY due_at LIMIT 5').all<{ id: number; text: string; due_at: number }>();
  return c.json({
    time: formatIST(new Date()), stopped: await isStopped(env), quiet: describeQuiet(await getQuiet(env)),
    google: (await isConnected(env)) ? ((await writeEnabled(env)) ? 'read+write' : 'read') : 'off',
    ai: { gemini: await getUsage(env, 'gemini'), groq: await getUsage(env, 'groq') }, yt_units: await getUsage(env, 'yt_units'),
    pending: await listPending(env), reminders: reminders.results.map((r) => ({ id: r.id, text: r.text, due: formatIST(r.due_at) })),
  });
});

appRoutes.post('/chat', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').trim().slice(0, 2000);
  if (!text) return c.json({ error: 'text khali hai' }, 400);
  if (await isStopped(c.env)) return c.json({ say: 'STOP mode on hai. Telegram par "KIRA START" bhejo.', pending: [] });
  try {
    const r = await handleText(c.env, 'app', text, { locked: !!b.locked });
    return c.json({ say: r.text, pending: r.pending });
  } catch (e) {
    console.error('app chat failed', String(e).slice(0, 200));
    return c.json({ say: 'Boss, andar kuch gadbad ho gayi.', pending: [] }, 500);
  }
});

appRoutes.get('/approvals', async (c) => c.json({ pending: await listPending(c.env) }));
appRoutes.post('/approvals/:id/:verb', async (c) => {
  const b = await json(c);
  const { id, verb } = c.req.param();
  if (b.locked) return c.json({ say: LOCKED_MSG }, 403); // approving needs an unlocked phone
  if (await isStopped(c.env)) return c.json({ say: 'STOP mode on hai.' }, 409);
  if (verb === 'approve') return c.json({ say: await approvePending(c.env, id) });
  if (verb === 'reject') return c.json({ say: await rejectPending(c.env, id) });
  return c.json({ error: 'verb' }, 400);
});

appRoutes.post('/fcm', async (c) => {
  const t = String((await json(c)).token ?? '');
  if (t.length < 20 || t.length > 4096) return c.json({ error: 'token' }, 400);
  await c.env.DB.prepare('INSERT INTO device_push(token_hash,fcm_token,ts) VALUES(?,?,?) ON CONFLICT(token_hash) DO UPDATE SET fcm_token=excluded.fcm_token, ts=excluded.ts')
    .bind(c.get('dev'), t, Date.now()).run();
  return c.json({ ok: true });
});

// What KIRA sent on its own (briefs, alerts). Needs an unlocked phone because briefs can hold mail and portfolio details.
appRoutes.get('/feed', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const { results } = await c.env.DB.prepare('SELECT id,kind,text,ts FROM feed ORDER BY id DESC LIMIT 30').all();
  return c.json({ items: results });
});

appRoutes.get('/mail', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  try {
    const { items, hidden } = await unreadMails(c.env, 8);
    return c.json({ items: items.map((m) => ({ id: m.id, from: m.from, subject: m.subject })), hidden });
  } catch (e) { return c.json({ error: friendlyError(e) ?? 'mail nahi mila' }, 502); }
});

// REAL portfolio: the same fixed template as Telegram /portfolio, no AI in between. Never while locked.
appRoutes.get('/portfolio', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json({ text: (await stockCommand(c.env, '/portfolio')) ?? 'Portfolio nahi mila.' });
});

appRoutes.post('/stop', async (c) => {
  const on = !!(await json(c)).on;
  await setSetting(c.env, 'stop', on ? '1' : '0'); await audit(c.env, 'kill_switch', 'L0', on ? 'stop-app' : 'start-app');
  return c.json({ stopped: on });
});

// ---- WhatsApp bridge (the phone reads notifications; replies go through approval + the notification's own reply action)
appRoutes.post('/wa/incoming', async (c) => {
  const b = await json(c);
  return c.json(await incomingWhatsApp(c.env, String(b.contact ?? '').slice(0, 60), String(b.text ?? '')));
});
appRoutes.post('/wa/draft', async (c) => {
  const b = await json(c);
  const r = await executeTool(c.env, 'wa_reply', { contact: b.contact, text: b.text, key: b.key }, 'owner', { locked: !!b.locked });
  return c.json({ say: r.text, pending: r.pending ? [r.pending] : [] });
});

// ---- Phone command queue
appRoutes.get('/outbox', async (c) => c.json({ items: await claimOutbox(c.env) }));
appRoutes.post('/outbox/:id', async (c) => {
  const b = await json(c);
  await finishOutbox(c.env, Number(c.req.param('id')), !!b.ok, String(b.note ?? ''));
  return c.json({ ok: true });
});

// ---- Meeting mode
appRoutes.post('/meeting', async (c) => {
  const b = await json(c);
  const transcript = String(b.transcript ?? '');
  if (transcript.trim().length < 40) return c.json({ error: 'transcript bahut chhota hai' }, 400);
  return c.json(await saveMeeting(c.env, String(b.title ?? ''), transcript));
});
appRoutes.get('/meetings', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id,ts,title,summary,actions FROM meetings ORDER BY id DESC LIMIT 30').all<any>();
  return c.json({ items: results.map((m) => ({ ...m, actions: JSON.parse(m.actions || '[]') })) });
});

// ---- Dashboard data
appRoutes.get('/facts', async (c) => c.json({ items: await listFacts(c.env, 300) }));
appRoutes.post('/facts', async (c) => c.json(await addFact(c.env, String((await json(c)).text ?? ''), 'note', 'user')));
appRoutes.delete('/facts/:id', async (c) => c.json({ ok: await deleteFact(c.env, Number(c.req.param('id'))) }));
appRoutes.get('/audit', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT ts,tool,level,status,detail FROM audit ORDER BY id DESC LIMIT 60').all();
  return c.json({ items: results });
});
appRoutes.get('/devices', async (c) => c.json({ items: await listDevices(c.env), me: c.get('dev').slice(0, 6) }));
appRoutes.delete('/devices/:id', async (c) => c.json({ ok: await revokeDevice(c.env, c.req.param('id')) }));
appRoutes.get('/export', async (c) => c.body(JSON.stringify(await buildBackup(c.env)), 200, {
  'content-type': 'application/json', 'content-disposition': 'attachment; filename="kira-backup.json"',
}));
appRoutes.post('/restore', async (c) => {
  const text = await c.req.text();
  if (text.length > 4_000_000) return c.json({ error: 'file bahut badi' }, 413);
  try { return c.json({ say: await restoreBackup(c.env, JSON.parse(text)) }); }
  catch (e) { return c.json({ error: String(e instanceof Error ? e.message : e).slice(0, 150) }, 400); }
});



// ---- Phase 10: Live voice and EDITH (photos, PDFs, shared links). All need an unlocked phone except the Live tool bridge,
// which applies the lock policy per call.
appRoutes.post('/live/token', async (c) => {
  try { return c.json(await mintLiveToken(c.env)); }
  catch (e) { return c.json({ error: friendlyError(e) ?? 'Live voice abhi nahi chal sakti.' }, 503); }
});
appRoutes.post('/live/tool', async (c) => {
  const b = await json(c);
  return c.json(await liveTool(c.env, String(b.name ?? ''), b.args, !!b.locked));
});
const AI_DOWN = 'AI abhi available nahi hai, thodi der baad try karo.';
appRoutes.post('/vision', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
  try { return c.json({ answer: await askAboutMedia(c.env, { mime: String(b.mime ?? ''), b64: String(b.data ?? ''), question: String(b.question ?? '') }) }); }
  catch (e) { return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? 'Ye file nahi padh payi.') }, 422); }
});
appRoutes.post('/share', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
  try { return c.json({ summary: await summarizeShared(c.env, { url: b.url ? String(b.url) : undefined, text: b.text ? String(b.text) : undefined }) }); }
  catch (e) { return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? 'Ye share nahi padh payi.') }, 422); }
});

appRoutes.get('/health', async (c) => c.json(await healthReport(c.env)));
