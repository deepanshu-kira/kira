import type { Env } from '../types.ts';
import { proactive } from '../friday/notify.ts';
import { approveNow, dropPending } from './auto.ts';
import type { ShortRow } from './store.ts';

// Review before public: Shorts are uploaded private; only Boss's tap makes one public. privacy: private (waiting) | rejected | public.
export async function sendReview(env: Env, r: ShortRow, quality: unknown, notes: unknown, when = ''): Promise<void> {
  const q = typeof quality === 'number' ? `Quality ${quality}/10` : 'Quality check nahi hua';
  const extra = typeof notes === 'string' && notes ? `\nKami: ${notes.slice(0, 300)}` : '';
  await proactive(env, 'short_review', `Short review karo, Boss (#${r.id})\n${r.title}\nhttps://youtu.be/${r.video_id}\n${q}${extra}${when ? `\n${when}` : ''}`, 'silent', { inline_keyboard: [[
    { text: 'Public karo', callback_data: `sr:ok:${r.id}` }, { text: 'Dobara banao', callback_data: `sr:redo:${r.id}` }, { text: 'Reject', callback_data: `sr:no:${r.id}` },
  ]] });
}

export async function reviewShort(env: Env, action: string, id: number): Promise<string> {
  const r = await env.DB.prepare("SELECT * FROM shorts WHERE id=? AND privacy='private' AND dry_run=0 AND video_id<>''").bind(id).first<ShortRow>();
  if (!r) return 'Is number ki koi Short review mein nahi hai.';
  if (action === 'ok') {
    const res = await approveNow(env, r);
    return res.ok ? 'Public karne ka kaam shuru ho gaya, ho jaye to bataungi.' : res.message;
  }
  if (action === 'no' || action === 'redo') {
    await dropPending(env, id);
    await env.DB.prepare("UPDATE shorts SET privacy='rejected' WHERE id=?").bind(id).run();
    if (action === 'no') return 'Reject kar di. YouTube par private hi rahegi.';
  }
  return `Aise bhejo, aakhir mein kya sudharna hai likh do:\n/short now force ${r.topic}. Sudhar: `;
}
