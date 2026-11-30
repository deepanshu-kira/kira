import type { Env } from '../types.ts';
import { getSetting, setSetting, audit } from '../db.ts';
import { GoogleNotConnected, isConnected } from '../google/client.ts';
import { newMails, senderName, IMPORTANT_Q } from '../google/gmail.ts';
import { istParts } from './schedule.ts';
import { proactive } from './notify.ts';

const clean = (s: string, n: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function fmtMailAlert(items: { from: string; subject: string }[], hidden: number, more: number): string {
  const lines = items.map((m) => `- ${senderName(m.from)}: ${clean(m.subject, 90)}`);
  const extra = [hidden ? `${hidden} sensitive mail chhupa diya` : '', more ? `aur ${more} naye mail` : ''].filter(Boolean).join(', ');
  return `Naya important mail, Boss:\n${lines.join('\n')}${extra ? `\n(${extra})` : ''}`;
}

/**
 * Every 15 minutes: announce NEW unread mails Gmail itself marks "important". Plain code, no AI.
 * First run only records what is already there (no flood). OTP/bank/password mails never appear.
 */
export async function mailWatch(env: Env): Promise<void> {
  if (!(await isConnected(env))) return;
  const day = istParts().day;
  try {
    const { results } = await env.DB.prepare('SELECT id FROM seen_mail WHERE ts>?').bind(Date.now() - 3 * 86_400_000).all<{ id: string }>();
    const seen = new Set(results.map((r) => r.id));
    const baseline = (await getSetting(env, 'mail_base')) === '1';
    const r = await newMails(env, IMPORTANT_Q, seen, 5);
    const fresh = r.allIds.filter((id) => !seen.has(id));
    const markSeen = () => fresh.length
      ? env.DB.batch(fresh.map((id) => env.DB.prepare('INSERT OR IGNORE INTO seen_mail(id,ts) VALUES(?,?)').bind(id, Date.now())))
      : Promise.resolve();
    if (!baseline) { await markSeen(); await setSetting(env, 'mail_base', '1'); return; }
    if (r.items.length) await proactive(env, 'mail', fmtMailAlert(r.items, r.hidden, r.more), 'normal'); // send first, then mark: a failed send is retried, never lost
    if (r.items.length || r.hidden) await audit(env, 'mail_alert', 'L0', 'sent', `n=${r.items.length} hidden=${r.hidden}`);
    await markSeen();
  } catch (e) {
    if (e instanceof GoogleNotConnected) {
      // Login died (OAuth app in "Testing" or access revoked). Tell Boss once per day, not every 15 minutes.
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').bind(`g_notice_${day}`, '1').run();
      if ((ins.meta.changes ?? 0) === 1) await proactive(env, 'google', 'Google login expire ho gaya Boss, isliye mail alerts ruke hain. /connect_google se dobara jodo.', 'silent');
      return;
    }
    throw e;
  }
}
