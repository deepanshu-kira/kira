import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { proactive } from '../friday/notify.ts';
import { istParts } from '../friday/schedule.ts';
import { istDateKey } from '../lib/time.ts';
import { isConnected } from '../google/client.ts';
import { newMails, senderName } from '../google/gmail.ts';
import { classifyMail, companyMatches, nextStatus, type MailKind } from './classify.ts';
import { setStatus, alertMin, jobLine, FOLLOWUP_DAYS } from './store.ts';

// v5.16 Jobs: the three things KIRA does about jobs on its own, from the existing 5-minute cron (plain code, no AI call):
//  1. tell Boss about NEW good matches, 2. remind about applications nobody answered, 3. notice a company's reply in Gmail.
const MAIL_EVERY_MS = 30 * 60_000;
export const JOB_MAIL_Q = 'newer_than:3d -category:promotions -category:social -category:forums (application OR applied OR interview OR candidate OR candidature OR position OR role OR hiring OR recruitment OR opportunity OR offer OR shortlisted OR assessment)';

export const JOBS_MARKUP = { inline_keyboard: [[{ text: 'Sab apply queue karo', callback_data: 'jb:all' }]] };

export async function jobsTick(env: Env, now = Date.now()): Promise<void> {
  await newJobAlert(env, now).catch((e) => console.error('jobs alert failed', String(e).slice(0, 160)));
  await followUps(env, now).catch((e) => console.error('jobs followup failed', String(e).slice(0, 160)));
  await mailReplies(env, now).catch((e) => console.error('jobs mail failed', String(e).slice(0, 160)));
}

/** New jobs that Boss has not been told about: one message with the best ones. Jobs under the match limit are marked as told without a message. */
export async function newJobAlert(env: Env, _now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare("SELECT id,title,company,location,match_pct,status FROM jobs WHERE notified=0 AND status='new' ORDER BY match_pct DESC, id DESC LIMIT 50")
    .all<{ id: number; title: string; company: string; location: string; match_pct: number; status: string }>();
  if (!results.length) return 0;
  const min = await alertMin(env);
  const good = results.filter((j) => j.match_pct >= min);
  if (good.length) {
    const top = good.slice(0, 6).map((j) => jobLine(j)).join('\n');
    const more = good.length > 6 ? `\n...aur ${good.length - 6} dashboard ke Jobs tab mein.` : '';
    await proactive(env, 'jobs', `Naye jobs mile, Boss (${good.length} acche match, ${min}%+):\n${top}${more}\n\nEk saath apply karne ke liye neeche dabao ya "/jobs apply all" bhejo.`, 'normal', JOBS_MARKUP);
  }
  const marks = results.map(() => '?').join(',');
  await env.DB.prepare(`UPDATE jobs SET notified=1 WHERE id IN (${marks})`).bind(...results.map((r) => r.id)).run();
  return good.length;
}

/** Once a day after 10:00 IST: applications that are 7 days old with no reply. Each is mentioned once. */
export async function followUps(env: Env, now = Date.now()): Promise<number> {
  const p = istParts(now), today = istDateKey(new Date(now));
  if (p.min < 10 * 60 || (await getSetting(env, 'jobs_fu_day')) === today) return 0;
  await setSetting(env, 'jobs_fu_day', today); // claim first
  const { results } = await env.DB.prepare("SELECT id,title,company,location,match_pct,status FROM jobs WHERE status='applied' AND followup_at IS NOT NULL AND followup_at<=? ORDER BY followup_at LIMIT 15")
    .bind(now).all<{ id: number; title: string; company: string; location: string; match_pct: number; status: string }>();
  if (!results.length) return 0;
  await proactive(env, 'jobs', `${results.length} application par ${FOLLOWUP_DAYS} din se koi jawab nahi, Boss. Ek chhota follow-up mail ya LinkedIn message bhej do:\n${results.map((j) => jobLine(j)).join('\n')}\n\nJawab aaye to: /job <id> interview (ya replied / rejected).`, 'normal');
  const marks = results.map(() => '?').join(',');
  await env.DB.prepare(`UPDATE jobs SET followup_at=NULL WHERE id IN (${marks})`).bind(...results.map((r) => r.id)).run();
  return results.length;
}

const SEEN_KEEP = 300;
const MSG: Record<MailKind, (company: string, title: string, subject: string) => string> = {
  offer: (c, t, s) => `OFFER ka mail aaya lagta hai, Boss! ${c} (${t})\nMail: ${s}\nPoora mail khud padh lo.`,
  interview: (c, t, s) => `${c} se interview / test ka mail aaya, Boss (${t})\nMail: ${s}\nJaldi jawab do.`,
  rejected: (c, t, s) => `${c} ne is baar aage nahi badhaya (${t}).\nMail: ${s}\nKoi baat nahi, agla.`,
  replied: (c, t, s) => `${c} ka jawab aaya hai (${t}).\nMail: ${s}`,
};

/** Every 30 minutes, only while some application is waiting and Google is connected: reads new mail and matches it to the jobs Boss applied to. */
export async function mailReplies(env: Env, now = Date.now(), deps: { newMails: typeof newMails; isConnected: typeof isConnected } = { newMails, isConnected }): Promise<number> {
  if (now - Number((await getSetting(env, 'jobs_mail_at')) ?? 0) < MAIL_EVERY_MS) return 0;
  await setSetting(env, 'jobs_mail_at', String(now));
  const { results: open } = await env.DB.prepare("SELECT id,title,company,status FROM jobs WHERE status IN ('new','queued','applied','replied','interview') ORDER BY (status IN ('new','queued')), first_seen DESC LIMIT 500").all<{ id: number; title: string; company: string; status: string }>();
  if (!open.length || !(await deps.isConnected(env))) return 0;

  let seenList: string[] = [];
  try { const v = JSON.parse((await getSetting(env, 'jobs_mail_seen')) ?? '[]'); if (Array.isArray(v)) seenList = v.map(String); } catch { /* start fresh */ }
  const m = await deps.newMails(env, JOB_MAIL_Q, new Set(seenList), 8);

  let changed = 0;
  for (const mail of m.items) {
    const hay = `${mail.from} ${mail.subject} ${mail.snippet}`;
    const matches = open.filter((j) => companyMatches(j.company, hay, mail.from));
    if (!matches.length) continue;
    // an "application received" mail belongs to a job not yet marked applied; it is never a reply or an interview
    if (/thank you for applying|application (was |has been )?(sent|received|submitted)|you(r)? applied/i.test(hay)) {
      const waiting = matches.filter((j) => j.status === 'new' || j.status === 'queued');
      const target = waiting.find((j) => hay.toLowerCase().includes(j.title.toLowerCase())) ?? (waiting.length === 1 ? waiting[0] : undefined);
      if (target) {
        await setStatus(env, target.id, 'applied', 'mail se pata chala', now);
        target.status = 'applied';
        await proactive(env, 'jobs', `${target.company} (${target.title}) ko "applied" mark kar diya, confirmation mail aaya.`, 'normal');
        changed++;
      }
      continue;
    }
    const hit = matches.find((j) => j.status !== 'new' && j.status !== 'queued');
    if (!hit) continue;
    const kind = classifyMail(mail.subject, mail.snippet);
    if (!kind) continue;
    const next = nextStatus(hit.status, kind);
    if (next === hit.status) continue;
    hit.status = next; // a second mail in this same run must see the new status
    await env.DB.prepare('UPDATE jobs SET status=?, note=?, updated_at=?, followup_at=NULL WHERE id=?').bind(next, `${senderName(mail.from)}: ${mail.subject}`.slice(0, 300), now, hit.id).run();
    await proactive(env, 'jobs', MSG[kind](hit.company, hit.title, mail.subject.slice(0, 120)), kind === 'offer' || kind === 'interview' ? 'urgent' : 'normal');
    changed++;
  }
  const keep = [...new Set([...seenList, ...(m.more === 0 ? m.allIds : m.items.map((i) => i.id))])].slice(-SEEN_KEEP);
  await setSetting(env, 'jobs_mail_seen', JSON.stringify(keep));
  return changed;
}
