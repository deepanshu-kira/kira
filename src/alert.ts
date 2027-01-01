import type { Env } from './types.ts';
import { getSetting, setSetting } from './db.ts';
import { clock12 } from './lib/time.ts';

/**
 * v5.14: "kuch bhi dikkat ho, Telegram par turant bata do".
 *
 * ONE place for every "something is broken" message. Rules (so it is useful and never spammy):
 *  - It goes straight to Boss's Telegram chat through the Bot API. It does NOT use the quiet-hours queue (a broken KIRA must be reported at 3 AM too).
 *  - The same problem (same `key`) is reported at most once per `everyMs` (default 30 minutes). The slot is claimed BEFORE sending,
 *    and given back if both Telegram and the phone push failed, so a failed send is retried on the next problem/tick.
 *  - If Telegram itself is unreachable, a label-only push goes to the phone app (FCM) and a line is written to the app feed.
 *  - It never throws and never waits more than ~6 s, so an alert can never break the request that raised it.
 *  - Texts contain error summaries only (no keys, no mail/portfolio text); they are cut to 700 characters.
 */
const DEFAULT_EVERY_MS = 30 * 60_000;
const MAX_LEN = 700;

export interface AlertOpts { everyMs?: number; /** bypass the dedupe (recovery notices, tests) */ force?: boolean }

export const cleanAlert = (t: string, max = MAX_LEN): string => t
  .replace(/AIza[0-9A-Za-z_\-]{20,}/g, '[key]')                 // Google API keys
  .replace(/\b(gsk|nvapi|sk)[-_][0-9A-Za-z_\-]{16,}/g, '[key]')  // Groq / NVIDIA / OpenAI-style keys
  .replace(/bot\d{6,}:[0-9A-Za-z_\-]{20,}/g, 'bot[token]')       // Telegram bot token inside a URL
  .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

async function telegramSend(env: Env, text: string): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.OWNER_CHAT_ID) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: String(env.OWNER_CHAT_ID), text }),
        signal: AbortSignal.timeout(3_000),
      });
      if (res.ok) return true;
      if (res.status === 429 || res.status >= 500) continue; // short hiccup: one more try
      return false; // 400/401/403: retrying will not help (wrong token or chat id)
    } catch { /* timeout or network: one more try */ }
  }
  return false;
}

/** Backup path when Telegram is unreachable: a visible push (label only) to the phone app, plus a line in the app feed. */
async function phoneBackup(env: Env, text: string): Promise<boolean> {
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO feed(kind,text,ts) VALUES(?,?,?)').bind('alert', text.slice(0, 1800), Date.now()),
      env.DB.prepare('DELETE FROM feed WHERE id <= (SELECT MAX(id) - 30 FROM feed)'),
    ]);
    const { pushToDevices } = await import('./app/push.ts'); // loaded on demand: no import cycle with the AI code
    return (await pushToDevices(env, { title: 'KIRA: dikkat', body: 'KIRA mein dikkat hai. App kholkar dekhiye.', data: { type: 'feed' } })) > 0;
  } catch { return false; }
}

/** Tells Boss about a problem. Returns true when a message went out (Telegram or phone), false when it was a repeat or nothing could be sent. */
export async function alertBoss(env: Env, key: string, text: string, opts: AlertOpts = {}): Promise<boolean> {
  try {
    const slot = `alert_${key.replace(/[^a-z0-9_]/gi, '_').slice(0, 40)}`;
    const now = Date.now(), every = opts.everyMs ?? DEFAULT_EVERY_MS;
    const last = Number((await getSetting(env, slot)) ?? 0);
    if (!opts.force && now - last < every) return false;
    await setSetting(env, slot, String(now)); // claim first: two requests at once must not both send
    const body = cleanAlert(`⚠️ KIRA alert (${clock12(now)} IST)\n${text}`);
    const sent = (await telegramSend(env, body)) || (await phoneBackup(env, body));
    if (!sent) await setSetting(env, slot, String(last)); // nothing got through: give the slot back so the next problem retries
    return sent;
  } catch (e) {
    console.error('alert failed', String(e).slice(0, 120));
    return false;
  }
}

/** Good news after a problem (always sent, never deduped). */
export async function tellBoss(env: Env, text: string): Promise<boolean> {
  try { return (await telegramSend(env, cleanAlert(`✅ KIRA (${clock12()} IST)\n${text}`))) || (await phoneBackup(env, text)); } catch { return false; }
}

/** A scheduled report: longer than an alert (Telegram allows 4096 characters). */
export async function sendReport(env: Env, text: string): Promise<boolean> {
  try { const body = cleanAlert(text, 3500); return (await telegramSend(env, body)) || (await phoneBackup(env, body)); } catch { return false; }
}

/** Telegram only (no phone backup), so the caller knows whether the report really reached Telegram. */
export async function reportToTelegram(env: Env, text: string): Promise<boolean> {
  try { return await telegramSend(env, cleanAlert(text, 3500)); } catch { return false; }
}

/** Waits for an alert for at most `ms`, so a request that is about to fail still answers quickly. */
export async function alertSoon(env: Env, key: string, text: string, opts: AlertOpts = {}, ms = 4_000): Promise<void> {
  await Promise.race([alertBoss(env, key, text, opts), new Promise((r) => setTimeout(r, ms))]);
}

/** One short line per failed AI: "gemini: 429 quota ...". Used by the "no AI can answer" alert. */
export function errorSummary(errors: string[]): string {
  return errors.map((e) => e.replace(/\s+/g, ' ').slice(0, 110)).join('\n');
}
