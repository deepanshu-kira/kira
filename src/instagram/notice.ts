import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { proactive } from '../friday/notify.ts';
import { cancelPost } from './posts.ts';

// Har scheduled post se 30 min pehle Telegram notify. Cancel na karo to tay samay par post (auto approve).
const LEAD = 30 * 60_000;
const KEY = 'ig_asked';

export async function noticeTick(env: Env, now = Date.now()): Promise<void> {
  const { results } = await env.DB.prepare("SELECT p.id,p.kind,p.caption,p.run_at,p.created_at,EXISTS(SELECT 1 FROM ig_daily d WHERE d.post_id=p.id) AS daily FROM ig_posts p WHERE p.status='queued' AND p.run_at<=? ORDER BY p.run_at LIMIT 5")
    .bind(now + LEAD).all<{ id: number; kind: string; caption: string; run_at: number; created_at: number; daily: number }>();
  if (!results.length) return;
  const asked: string[] = JSON.parse((await getSetting(env, KEY)) ?? '[]');
  for (const p of results) {
    // Boss ne khud 30 min se kam samay wali post banayi ("abhi post karo") to use roka nahi jata
    if (!p.daily && p.run_at - p.created_at < LEAD) continue;
    if (asked.some((a) => a.startsWith(`${p.id}@`) && a === `${p.id}@${p.run_at}`)) continue;
    const at = Math.max(p.run_at, now + LEAD);
    // pehle samay aage: message fail hua to bhi bina notify post nahi hogi
    if (at !== p.run_at) await env.DB.prepare("UPDATE ig_posts SET run_at=? WHERE id=? AND status='queued'").bind(at, p.id).run();
    const time = new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
    await proactive(env, 'instagram_review', `Instagram ${p.kind} #${p.id} ${time} IST par post hogi.\n${p.caption.slice(0, 300)}\n\nApprove na karo to bhi apne-aap post ho jayegi.`, 'silent',
      { inline_keyboard: [[{ text: 'Approve', callback_data: `ig:ok:${p.id}` }, { text: 'Cancel', callback_data: `ig:no:${p.id}` }]] });
    asked.push(`${p.id}@${at}`);
    await setSetting(env, KEY, JSON.stringify(asked.slice(-40)));
  }
}

export async function noticeAction(env: Env, action: string, id: number): Promise<string> {
  if (action === 'no') return (await cancelPost(env, id)) ? 'Cancel kar di, post nahi hogi.' : 'Ye post ab cancel nahi ho sakti.';
  return 'Approved. Tay samay par post hogi.';
}
