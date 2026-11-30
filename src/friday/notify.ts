import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { sendMessage } from '../telegram.ts';
import { inQuiet, istParts, parseHHMM, fmtHHMM } from './schedule.ts';

/**
 * normal  - briefs, rule and mail alerts: HELD during quiet hours, sent as one digest afterwards.
 * urgent  - reminders Boss set himself: always sent, with sound.
 * silent  - Stockky pushes / status: always sent, but without a notification sound during quiet hours.
 */
export type Urgency = 'normal' | 'urgent' | 'silent';
export const DEFAULT_QUIET = { start: 23 * 60, end: 7 * 60 };
const HELD_CAP = 40;

export async function getQuiet(env: Env): Promise<{ start: number | null; end: number | null }> {
  const s = await getSetting(env, 'quiet_start'), e = await getSetting(env, 'quiet_end');
  if (s === 'off') return { start: null, end: null };
  const start = s ? parseHHMM(s) : null, end = e ? parseHHMM(e) : null;
  return start !== null && end !== null ? { start, end } : DEFAULT_QUIET;
}
export function describeQuiet(q: { start: number | null; end: number | null }): string {
  return q.start === null || q.end === null ? 'band (koi quiet hours nahi)' : `${fmtHHMM(q.start)} se ${fmtHHMM(q.end)} IST`;
}

export async function isQuietNow(env: Env, now = Date.now()): Promise<boolean> {
  const q = await getQuiet(env);
  return inQuiet(istParts(now).min, q.start, q.end);
}

/** Proactive FRIDAY message. Returns 'held' when it was parked for quiet hours. */
export async function proactive(env: Env, kind: string, text: string, urgency: Urgency = 'normal'): Promise<'sent' | 'held'> {
  const quiet = await isQuietNow(env);
  if (quiet && urgency === 'normal') {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO held(kind,text,ts) VALUES(?,?,?)').bind(kind, text.slice(0, 1800), Date.now()),
      env.DB.prepare(`DELETE FROM held WHERE id <= (SELECT id FROM held ORDER BY id DESC LIMIT 1 OFFSET ${HELD_CAP})`),
    ]);
    return 'held';
  }
  await sendMessage(env, String(env.OWNER_CHAT_ID), text, undefined, { silent: quiet && urgency === 'silent' });
  return 'sent';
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
  await sendMessage(env, String(env.OWNER_CHAT_ID), buildDigest(results));
  await env.DB.prepare(`DELETE FROM held WHERE id <= ?`).bind(results[results.length - 1].id).run();
  return results.length;
}
