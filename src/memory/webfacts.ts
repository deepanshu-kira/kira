import type { Env } from '../types.ts';
import { addFact, deleteFact } from './memory.ts';
import { webAnswer, looksLikeOrder } from '../ai/websearch.ts';
import { istParts } from '../friday/schedule.ts';

// v5.10: facts KIRA learned from the internet by herself. category 'web', text "[web YYYY-MM-DD] topic: answer", so she (and Boss) can always see
// where it came from and how old it is. The daily job re-checks the oldest ones, so a saved rule/date/rate does not go stale for ever.

export const STALE_DAYS = 30;
const one = (s: string) => s.replace(/\s+/g, ' ').trim();

export async function learnFromWeb(env: Env, topic: string, question?: string): Promise<{ saved: boolean; text: string }> {
  const t = one(topic).slice(0, 60);
  const a = await webAnswer(env, question?.trim() || topic, { fresh: true });
  if (/pakka jawab nahi mila|shak wali/i.test(a.text)) return { saved: false, text: a.text };
  const body = one(a.text).slice(0, 270);
  if (looksLikeOrder(body)) return { saved: false, text: 'Jawab mein shak wali line thi, save nahi kiya.' };
  const fact = `[web ${istParts().day}] ${t}: ${body}${a.sources[0] ? ` (${a.sources[0]})` : ''}`.slice(0, 400);
  const r = await addFact(env, fact, 'web', 'web');
  return { saved: r.status !== 'rejected', text: a.text };
}

/** Re-check the oldest web facts (at most `max` per run). A failed re-check keeps the old fact. Returns how many were refreshed. */
export async function refreshStaleWebFacts(env: Env, max = 2, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare("SELECT id,text FROM facts WHERE category='web' AND created_at < ? ORDER BY created_at LIMIT ?")
    .bind(now - STALE_DAYS * 86_400_000, max).all<{ id: number; text: string }>();
  let n = 0;
  for (const f of results) {
    const m = /^\[web [\d-]+\] (.+?): /.exec(f.text);
    if (!m) continue;
    try {
      const r = await learnFromWeb(env, m[1]);
      if (r.saved) { await deleteFact(env, f.id); n++; }
    } catch (e) { console.error('web fact refresh failed', f.id, String(e).slice(0, 120)); }
  }
  return n;
}
