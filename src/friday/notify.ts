import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { sendMessage } from '../telegram.ts';
import { saveAnswer } from '../app/results.ts';
import { pushToDevices } from '../app/push.ts';
import { inQuiet, istParts, parseHHMM } from './schedule.ts';
import { fmt12 } from '../lib/time.ts';

/**
 * normal  - briefs, rule and mail alerts: HELD during quiet hours, sent as one digest afterwards.
 * urgent  - reminders Boss set himself: always sent, with sound.
 * silent  - Stockky pushes / status: always sent, but without a notification sound during quiet hours.
 */
export type Urgency = 'normal' | 'urgent' | 'silent';
export const DEFAULT_QUIET = { start: 23 * 60, end: 7 * 60 };
const HELD_CAP = 40;
const KEEP_PROACTIVE = /^(brief:|automation|youtube|instagram|rules)/;

export async function getQuiet(env: Env): Promise<{ start: number | null; end: number | null }> {
  const s = await getSetting(env, 'quiet_start'), e = await getSetting(env, 'quiet_end');
  if (s === 'off') return { start: null, end: null };
  const start = s ? parseHHMM(s) : null, end = e ? parseHHMM(e) : null;
  return start !== null && end !== null ? { start, end } : DEFAULT_QUIET;
}
export function describeQuiet(q: { start: number | null; end: number | null }): string {
  return q.start === null || q.end === null ? 'band (koi quiet hours nahi)' : `${fmt12(q.start)} se ${fmt12(q.end)} IST`;
}

export async function isQuietNow(env: Env, now = Date.now()): Promise<boolean> {
  const q = await getQuiet(env);
  return inQuiet(istParts(now).min, q.start, q.end);
}

/** Proactive FRIDAY message. Returns 'held' when it was parked for quiet hours. */
export async function proactive(env: Env, kind: string, text: string, urgency: Urgency = 'normal', markup?: { inline_keyboard: { text: string; callback_data: string }[][] }): Promise<'sent' | 'held'> {
  const quiet = await isQuietNow(env);
  // v5.7: the full text is also kept in the dashboard's Nateeje tab (the quiet-hours copy below is cut to 1800 chars, the Telegram digest to a few lines)
  if (KEEP_PROACTIVE.test(kind)) await saveAnswer(env, { source: kind.startsWith('brief:') ? 'brief' : kind, title: kind.startsWith('brief:') ? `Brief: ${kind.slice(6)}` : `${kind}: ${text.split('\n')[0]}`, text });
  if (quiet && urgency === 'normal') {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO held(kind,text,ts) VALUES(?,?,?)').bind(kind, text.slice(0, 1800), Date.now()),
      env.DB.prepare(`DELETE FROM held WHERE id <= (SELECT id FROM held ORDER BY id DESC LIMIT 1 OFFSET ${HELD_CAP})`),
    ]);
    return 'held';
  }
  await sendMessage(env, String(env.OWNER_CHAT_ID), text, markup, { silent: quiet && urgency === 'silent' });
  await toApp(env, kind, text, quiet && urgency === 'silent');
  return 'sent';
}

/** Generic lock-screen text. Briefs, alerts and mail go to Google's FCM servers, so only a label travels, never the content. */
export function pushLabel(kind: string, text: string): string {
  if (kind === 'reminder') return text.replace(/^Reminder, Boss:\s*/, '').slice(0, 120);
  if (kind.startsWith('brief:')) return 'Aapki brief taiyar hai. App kholkar dekhiye.';
  if (kind === 'rules') return 'Ek alert rule fire hua.';
  if (kind === 'mail') return 'Naya important mail aaya.';
  return 'KIRA ka naya sandesh.';
}

/** Keeps a copy for the app/dashboard feed and sends a visible (label-only) push. Best effort, never throws. */
async function toApp(env: Env, kind: string, text: string, quietSilent: boolean): Promise<void> {
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO feed(kind,text,ts) VALUES(?,?,?)').bind(kind, text.slice(0, 1800), Date.now()),
      env.DB.prepare('DELETE FROM feed WHERE id <= (SELECT MAX(id) - 30 FROM feed)'),
    ]);
    if (!quietSilent) await pushToDevices(env, { title: 'KIRA', body: pushLabel(kind, text), data: { type: 'feed' } });
  } catch (e) { console.error('toApp failed', String(e).slice(0, 120)); }
}

const DIGEST_MAX = 3800; // under the 3,900-char Telegram chunk size, so a digest is always ONE message (a half-sent digest would be re-sent in full)

/** Quiet-hours digest that always fits one message: each item gets an equal share, long ones are cut with "...". */
export function buildDigest(items: { kind: string; text: string }[]): string {
  const n = items.length;
  const head = `Quiet hours mein ${n} cheez${n > 1 ? 'en' : ''} ruki thi, Boss:\n\n`;
  const briefs = [...new Set(items.filter((i) => i.kind.startsWith('brief:')).map((i) => i.kind.slice(6)))];
  const tail = briefs.length ? `\n\nPoori brief ke liye: ${briefs.map((b) => `/brief ${b}`).join(', ')}` : '';
  const overhead = items.reduce((a, i) => a + i.kind.length + 5, 0); // "[kind] " plus the blank line between items
  const share = Math.max(60, Math.floor((DIGEST_MAX - head.length - tail.length - overhead) / n));
  const cut = (t: string) => (t.length > share ? `${t.slice(0, share - 3).trimEnd()}...` : t);
  const body = items.map((i) => `[${i.kind}] ${cut(i.text)}`).join('\n\n');
  return (head + body + tail).slice(0, DIGEST_MAX);
}

/** Once quiet hours are over, deliver everything held as one digest. */
export async function flushHeld(env: Env): Promise<number> {
  if (await isQuietNow(env)) return 0;
  const { results } = await env.DB.prepare('SELECT id,kind,text FROM held ORDER BY id').all<{ id: number; kind: string; text: string }>();
  if (!results.length) return 0;
  const digest = buildDigest(results);
  await sendMessage(env, String(env.OWNER_CHAT_ID), digest);
  await toApp(env, 'digest', digest, false);
  await env.DB.prepare(`DELETE FROM held WHERE id <= ?`).bind(results[results.length - 1].id).run();
  return results.length;
}
