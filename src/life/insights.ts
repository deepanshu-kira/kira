// Phase 15: "smart suggestions". Only arithmetic on Boss's own numbers (this week vs the 4 weeks before, month pace, slipping habits). No AI call.
// Every line says what it compared, so it is a hint to look at, never a verdict. Expense notes are data and only appear clipped.
import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { istParts } from '../friday/schedule.ts';
import { rs } from '../skills/util.ts';
import { dayAdd, daysBetween, daysInMonth, pctMore, projectMonth } from './logic.ts';

const NICE: Record<string, string> = { food: 'khane-peene', grocery: 'ration/sabzi', fuel: 'petrol', travel: 'aane-jaane', bills: 'bills', health: 'dawai/doctor', entertainment: 'entertainment', shopping: 'shopping', rent: 'kiraya', other: 'baaki cheezon' };
const nice = (c: string) => NICE[c] ?? c;
const clean = (s: string, n: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// A category is flagged only when it is clearly more than its usual week (not noise).
export const RULES = { minThisWeek: 300, minRise: 200, ratio: 1.3, minHistoryDays: 14, maxLines: 5 };

export async function smartInsights(env: Env, now = Date.now()): Promise<string[]> {
  const td = istParts(now).day;
  const w0 = dayAdd(td, -6), p1 = dayAdd(td, -7), p0 = dayAdd(td, -34); // this week = [w0,td]; the 4 weeks before = [p0,p1]
  const mStart = `${td.slice(0, 7)}-01`, dom = Number(td.slice(8, 10)), dim = daysInMonth(Number(td.slice(0, 4)), Number(td.slice(5, 7)));
  // Six D1 queries in total (kept small on purpose: the weekly brief shares its free-plan budget with other sections).
  const w13 = dayAdd(td, -13);
  const [cats, one, budgetRaw, habs, overdue, mood] = await Promise.all([
    env.DB.prepare('SELECT category c, SUM(CASE WHEN day>=?1 THEN amount ELSE 0 END) cur, SUM(CASE WHEN day<=?2 THEN amount ELSE 0 END) prev FROM expenses WHERE day>=?3 AND day<=?4 GROUP BY category')
      .bind(w0, p1, p0, td).all<{ c: string; cur: number; prev: number }>(),
    env.DB.prepare('SELECT (SELECT MIN(day) FROM expenses) d, (SELECT COALESCE(SUM(amount),0) FROM expenses WHERE day>=?1 AND day<=?2) m, (SELECT MAX(amount) FROM expenses WHERE day>=?3 AND day<=?2) ta, (SELECT category FROM expenses WHERE day>=?3 AND day<=?2 ORDER BY amount DESC LIMIT 1) tc, (SELECT note FROM expenses WHERE day>=?3 AND day<=?2 ORDER BY amount DESC LIMIT 1) tn')
      .bind(mStart, td, w0).first<{ d: string | null; m: number; ta: number | null; tc: string | null; tn: string | null }>(),
    getSetting(env, 'pref_monthly_budget'),
    env.DB.prepare('SELECT h.name n, SUM(l.day>=?1) c, SUM(l.day<=?2) p FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.day>=?3 AND l.day<=?4 GROUP BY h.id').bind(w0, p1, w13, td).all<{ n: string; c: number; p: number }>(),
    env.DB.prepare('SELECT COUNT(*) n, MIN(due_day) oldest FROM tasks WHERE done=0 AND due_day<?').bind(td).first<{ n: number; oldest: string | null }>(),
    env.DB.prepare('SELECT SUM(day>=?1) nn, AVG(CASE WHEN day>=?1 THEN mood END) an, SUM(day<=?2) np, AVG(CASE WHEN day<=?2 THEN mood END) ap FROM journal WHERE day>=?3 AND day<=?4 AND mood IS NOT NULL')
      .bind(w0, p1, w13, td).first<{ nn: number | null; an: number | null; np: number | null; ap: number | null }>(),
  ]);
  const lines: { w: number; t: string }[] = [];
  const history = one?.d ? daysBetween(one.d, td) + 1 : 0;
  const weekTotal = cats.results.reduce((a, r) => a + r.cur, 0);

  // 1. a category clearly above its usual week (needs 2+ weeks of history, otherwise "usual" means nothing)
  if (history >= RULES.minHistoryDays) {
    const weeks = Math.min(4, Math.max(1, Math.floor((history - 7) / 7)));
    const usual = new Map(cats.results.map((r) => [r.c, r.prev / weeks]));
    const jumps = cats.results
      .map((r) => ({ c: r.c, now: r.cur, before: usual.get(r.c) ?? 0 }))
      .filter((x) => x.before > 0 && x.now >= RULES.minThisWeek && x.now >= x.before * RULES.ratio && x.now - x.before >= RULES.minRise)
      .sort((a, b) => (b.now - b.before) - (a.now - a.before)).slice(0, 2);
    for (const j of jumps) lines.push({ w: 90, t: `💸 Is hafte ${nice(j.c)} pe ${rs(j.now)} gaya, jabki pichhle hafton ka aam hafta ${rs(Math.round(j.before))} tha (${pctMore(j.now, j.before)}% zyada).` });
    const usualTotal = [...usual.values()].reduce((a, v) => a + v, 0);
    if (usualTotal > 0 && weekTotal >= usualTotal * 1.25 && weekTotal - usualTotal >= 500) lines.push({ w: 60, t: `📈 Kul kharcha is hafte ${rs(weekTotal)} hai, aam hafte (${rs(Math.round(usualTotal))}) se ${pctMore(weekTotal, usualTotal)}% upar.` });
    else if (usualTotal > 0 && weekTotal > 0 && weekTotal <= usualTotal * 0.7 && usualTotal - weekTotal >= 500) lines.push({ w: 30, t: `👍 Is hafte kharcha ${rs(weekTotal)}, aam hafte (${rs(Math.round(usualTotal))}) se kam. Accha chal raha hai.` });
  }

  // 2. month pace against the budget
  const budget = Number(budgetRaw) || 0, spent = one?.m ?? 0, proj = projectMonth(spent, dom, dim);
  if (budget > 0 && spent > budget) lines.push({ w: 95, t: `⚠ Is mahine ka budget ${rs(budget)} paar ho chuka hai (${rs(spent - budget)} zyada).` });
  else if (budget > 0 && proj !== null && proj > budget * 1.05) {
    const left = dim - dom;
    lines.push({ w: 85, t: `⚠ Is raftaar se mahine ke end tak ~${rs(proj)} ho jayega (budget ${rs(budget)}). Bache ${left} din mein roz ${rs(Math.max(0, Math.floor((budget - spent) / Math.max(1, left))))} se kam rakho to budget mein rahoge.` });
  }

  // 3. one big expense dominating the week
  if (one?.ta && weekTotal >= 500 && one.ta >= weekTotal * 0.5) lines.push({ w: 50, t: `🔎 Is hafte ka ${Math.round((one.ta / weekTotal) * 100)}% ek hi kharche mein gaya: ${rs(one.ta)} (${nice(one.tc ?? 'other')}${one.tn ? `, ${clean(one.tn, 30)}` : ''}).` });

  // 4. a habit that was solid last week and slipped this week (a habit with no log this week still counts as 0)
  for (const h of habs.results) {
    const now7 = h.c ?? 0, before = h.p ?? 0;
    if (before >= 5 && now7 <= before - 3) lines.push({ w: 80, t: `🔁 ${clean(h.n, 30)}: pichhle hafte ${before}/7, is hafte ${now7}/7. Streak dobara bana lo, aaj hi ek baar kar do.` });
  }

  // 5. overdue tasks piling up
  if ((overdue?.n ?? 0) >= 3 && overdue?.oldest) lines.push({ w: 70, t: `📋 ${overdue.n} tasks overdue hain, sabse purana ${daysBetween(overdue.oldest, td)} din se. Ek-do poore karke ya hata kar list halki karo.` });

  // 6. mood lower than the week before (a nudge to look at the diary, nothing more)
  if ((mood?.nn ?? 0) >= 3 && (mood?.np ?? 0) >= 3 && mood!.an !== null && mood!.ap !== null && mood!.ap - mood!.an >= 0.8) {
    lines.push({ w: 40, t: `😊 Mood is hafte ${mood!.an.toFixed(1)}/5 raha, pichhle hafte ${mood!.ap.toFixed(1)}/5. Kuch alag hua? /journal mein likh do.` });
  }

  return lines.sort((a, b) => b.w - a.w).slice(0, RULES.maxLines).map((l) => l.t);
}

export async function suggestionText(env: Env, now = Date.now()): Promise<string> {
  const l = await smartInsights(env, now);
  return l.length
    ? `💡 Smart salah (sirf aapke aankdon ka hisaab, AI nahi):\n${l.join('\n')}`
    : '💡 Abhi koi khaas baat nahi dikhi. Ya to sab normal hai, ya tulna ke liye data kam hai (kam se kam 2 hafte ka kharcha chahiye).';
}
