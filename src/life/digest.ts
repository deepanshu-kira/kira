// Phase 13: the personal-OS parts of FRIDAY's briefs, the day plan, and the dashboard snapshot. Plain code, no AI call.
// Each builder returns '' when Boss has no data of that kind, so people who do not use a feature never see an empty section.
import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';
import { istParts } from '../friday/schedule.ts';
import { GoogleNotConnected } from '../google/client.ts';
import { eventLines } from '../google/calendar.ts';
import { formatISTShort, istDayRange } from '../lib/time.ts';
import { rs } from '../skills/util.ts';
import { dayAdd, fmtDay } from './logic.ts';
import { smartInsights } from './insights.ts';
import { datedItems, findNotes, listDated, monthlyTrend, trendLine, pomoActive, pomoStatus } from './extras.ts';
import { budgetNote, cardsDue, habitRows, listLedger, listShow, moodStats, taskLine, upcomingBirthdays, type TaskRow } from './store.ts';

const clean = (s: string, n: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00+05:30`);

function birthdayLines(b: { name: string; days: number; turns: number | null }[]): string[] {
  const out: string[] = [];
  for (const x of b.filter((y) => y.days === 0)) out.push(`🎂 Aaj ${clean(x.name, 40)} ka janamdin hai${x.turns ? ` (${x.turns} saal)` : ''}! Wish karna mat bhoolna.`);
  const soon = b.filter((y) => y.days > 0);
  if (soon.length) out.push(`🎂 Aane wale janamdin: ${soon.slice(0, 4).map((x) => `${clean(x.name, 40)} (${x.days === 1 ? 'kal' : `${x.days} din`})`).join(', ')}`);
  return out;
}

/** One D1 query for "spent today" and "spent this month" together. */
async function spendNow(env: Env, td: string): Promise<{ today: number; month: number }> {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(CASE WHEN day=?1 THEN amount END),0) t, COALESCE(SUM(amount),0) m FROM expenses WHERE day>=?2 AND day<=?3')
    .bind(td, `${td.slice(0, 7)}-01`, `${td.slice(0, 7)}-31`).first<{ t: number; m: number }>();
  return { today: r?.t ?? 0, month: r?.m ?? 0 };
}

export async function lifeMorningLines(env: Env, now = Date.now()): Promise<string> {
  const td = istParts(now).day;
  const [tasks, habits, bdays, cards] = await Promise.all([
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 AND due_day<=? ORDER BY due_day, prio, id LIMIT 8').bind(td).all<TaskRow>(),
    habitRows(env, now), upcomingBirthdays(env, now, 7), cardsDue(env, now),
  ]);
  const lines: string[] = [];
  if (tasks.results.length) lines.push(`✅ Aaj ke / overdue tasks:\n${tasks.results.map((t) => taskLine(t, td)).join('\n')}`);
  const pending = habits.filter((h) => !h.doneToday);
  if (pending.length) lines.push(`🔁 Aaj ki habits: ${pending.map((h) => `${h.name}${h.streak ? ` (streak ${h.streak})` : ''}`).join(', ')}`);
  lines.push(...birthdayLines(bdays));
  if (cards) lines.push(`🃏 Flashcards due: ${cards} (/review)`);
  return lines.length ? `🗂 Aapka personal plan, Boss\n${lines.join('\n')}` : '';
}

export async function lifeNightLines(env: Env, now = Date.now()): Promise<string> {
  const td = istParts(now).day, tomorrow = dayAdd(td, 1);
  const [soon, doneToday, habits, spend, budgetRaw, moodToday, moodWeek, bdays] = await Promise.all([
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 AND due_day<=? ORDER BY due_day, prio, id LIMIT 5').bind(tomorrow).all<TaskRow>(),
    env.DB.prepare('SELECT COUNT(*) n FROM tasks WHERE done=1 AND done_at>=?').bind(dayStartMs(td)).first<{ n: number }>(),
    habitRows(env, now), spendNow(env, td), getSetting(env, 'pref_monthly_budget'),
    env.DB.prepare('SELECT COUNT(*) n FROM journal WHERE day=? AND mood IS NOT NULL').bind(td).first<{ n: number }>(),
    moodStats(env, 7, now), upcomingBirthdays(env, now, 1),
  ]);
  const lines: string[] = [];
  if (doneToday?.n || soon.results.length) lines.push(`✅ Aaj ${doneToday?.n ?? 0} task poore hue.${soon.results.length ? ` Kal tak ke / overdue:\n${soon.results.map((t) => taskLine(t, td)).join('\n')}` : ''}`);
  const pending = habits.filter((h) => !h.doneToday);
  if (habits.length) lines.push(pending.length ? `🔁 Aaj ki baaki habits: ${pending.map((h) => h.name).join(', ')} (streak toot sakti hai)` : '🔁 Aaj ki saari habits ho gayi, shabaash!');
  if (spend.today > 0) { const bn = budgetNote(spend.month, Number(budgetRaw) || 0); lines.push(`💸 Aaj ka kharcha ${rs(spend.today)}, is mahine ${rs(spend.month)}${bn ? ` (${bn})` : ''}.`); }
  if (moodWeek.n > 0 && !moodToday?.n) lines.push('😊 Aaj ka mood kaisa raha? /mood 1-5 likho.');
  const tmr = bdays.filter((b) => b.days === 1);
  if (tmr.length) lines.push(`🎂 Kal ${tmr.map((b) => clean(b.name, 40)).join(', ')} ka janamdin hai.`);
  return lines.length ? `🗂 Personal\n${lines.join('\n')}` : '';
}

export async function lifeWeekLines(env: Env, now = Date.now()): Promise<string> {
  const td = istParts(now).day, since = dayStartMs(dayAdd(td, -6)), from = dayAdd(td, -6);
  const [done, added, overdue, habits, spend, topCat, mood, goals] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) n FROM tasks WHERE done=1 AND done_at>=?').bind(since).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) n FROM tasks WHERE created_at>=?').bind(since).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due_day<?').bind(td).first<{ n: number }>(),
    habitRows(env, now),
    env.DB.prepare('SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM expenses WHERE day>=? AND day<=?').bind(from, td).first<{ s: number; n: number }>(),
    env.DB.prepare('SELECT category, SUM(amount) s FROM expenses WHERE day>=? AND day<=? GROUP BY category ORDER BY s DESC LIMIT 1').bind(from, td).first<{ category: string; s: number }>(),
    moodStats(env, 7, now),
    env.DB.prepare('SELECT title,target,progress,unit FROM goals WHERE done=0 ORDER BY id LIMIT 4').all<{ title: string; target: number; progress: number; unit: string }>(),
  ]);
  const lines: string[] = [];
  if (done?.n || added?.n || overdue?.n) lines.push(`✅ Tasks: ${done?.n ?? 0} poore, ${added?.n ?? 0} naye, ${overdue?.n ?? 0} overdue`);
  if (habits.length) {
    lines.push(`🔁 Habits (7 din mein): ${habits.map((h) => `${h.name} ${h.week}/7`).join(', ')}`);
    if (habits.length >= 2) {
      const best = habits.reduce((a, b) => (b.week > a.week ? b : a)), worst = habits.reduce((a, b) => (b.week < a.week ? b : a));
      if (best.week !== worst.week) lines.push(`   Sabse pakki: ${best.name} (${best.week}/7). Sabse zyada chhooti: ${worst.name} (${7 - worst.week} din miss).`);
    }
    const top = habits.reduce((a, b) => (b.streak > a.streak ? b : a));
    if (top.streak >= 3) lines.push(`   Sabse lambi chal rahi streak: ${top.name} (${top.streak} din).`);
  }
  if (spend?.n) lines.push(`💸 Kharcha: ${rs(spend.s)}${topCat ? `, sabse zyada ${topCat.category} (${rs(topCat.s)})` : ''}`);
  if (mood.avg !== null) lines.push(`😊 Mood ka average: ${mood.avg.toFixed(1)}/5 (${mood.n} entries)`);
  if (goals.results.length) lines.push(`🎯 Goals: ${goals.results.map((g) => `${clean(g.title, 30)} ${Math.round((g.progress / g.target) * 100)}%`).join(', ')}`);
  const hints = await smartInsights(env, now).catch(() => [] as string[]);
  if (hints.length) lines.push(`💡 Smart salah:\n${hints.join('\n')}`);
  return lines.length ? `🗂 Personal hafta\n${lines.join('\n')}` : '';
}

/** "Aaj ka plan": everything about today in one list. Used by the day_plan tool and /plan. The calendar part needs Google. */
export async function dayPlan(env: Env, now = Date.now(), withCalendar = true): Promise<string> {
  const td = istParts(now).day;
  const r = istDayRange(0, 1, new Date(now));
  const [rem, tasks, undated, habits, bdays, cards, spend] = await Promise.all([
    env.DB.prepare('SELECT text,due_at FROM reminders WHERE done=0 AND due_at>=? AND due_at<? ORDER BY due_at LIMIT 10').bind(r.from, r.to).all<{ text: string; due_at: number }>(),
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 AND due_day<=? ORDER BY due_day, prio, id LIMIT 12').bind(td).all<TaskRow>(),
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 AND due_day IS NULL ORDER BY prio, id LIMIT 3').all<TaskRow>(),
    habitRows(env, now), upcomingBirthdays(env, now, 3), cardsDue(env, now), spendNow(env, td),
  ]);
  const out: string[] = [`📅 Aaj, ${fmtDay(td)} (IST)`];
  if (withCalendar) {
    try { const ev = await eventLines(env, r.from, r.to); out.push(`🗓 Calendar:\n${ev.length ? ev.join('\n') : 'Aaj koi event nahi.'}`); }
    catch (e) { out.push(e instanceof GoogleNotConnected ? '🗓 Calendar: Google connect nahi hai (/connect_google).' : '🗓 Calendar abhi nahi mila.'); }
  }
  if (rem.results.length) out.push(`⏰ Reminders aaj:\n${rem.results.map((x) => `- ${formatISTShort(x.due_at)}: ${clean(x.text, 80)}`).join('\n')}`);
  if (tasks.results.length) out.push(`✅ Aaj ke / overdue tasks:\n${tasks.results.map((t) => taskLine(t, td)).join('\n')}`);
  if (undated.results.length) out.push(`📝 Bina date ke (kuch):\n${undated.results.map((t) => taskLine(t, td)).join('\n')}`);
  const pending = habits.filter((h) => !h.doneToday);
  if (pending.length) out.push(`🔁 Habits baaki: ${pending.map((h) => h.name).join(', ')}`);
  out.push(...birthdayLines(bdays));
  if (cards) out.push(`🃏 Flashcards due: ${cards}`);
  if (spend.today > 0) out.push(`💸 Aaj ab tak: ${rs(spend.today)}`);
  return out.join('\n\n');
}

/** Read-only picture for the dashboard's Life tab (needs an unlocked phone/browser, like mail and portfolio). */
export async function lifeSnapshot(env: Env, now = Date.now()) {
  const td = istParts(now).day;
  const from14 = dayAdd(td, -13);
  const [tasks, habits, spend, budget, bdays, goals, cards, ledger, lists, cat, daily, insights, notes, dated, datedList, trend, pomo, recentSpend, diary, ledgerRows, folks] = await Promise.all([
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 ORDER BY (due_day IS NULL), due_day, prio, id LIMIT 30').all<TaskRow>(),
    habitRows(env, now), spendNow(env, td), getSetting(env, 'pref_monthly_budget'), upcomingBirthdays(env, now, 30),
    env.DB.prepare('SELECT id,title,target,progress,unit FROM goals WHERE done=0 ORDER BY id LIMIT 10').all<{ id: number; title: string; target: number; progress: number; unit: string }>(),
    cardsDue(env, now), listLedger(env), listShow(env),
    env.DB.prepare('SELECT category c, SUM(amount) s FROM expenses WHERE day>=? AND day<=? GROUP BY category ORDER BY s DESC LIMIT 8').bind(`${td.slice(0, 7)}-01`, `${td.slice(0, 7)}-31`).all<{ c: string; s: number }>(),
    env.DB.prepare('SELECT day d, SUM(amount) s FROM expenses WHERE day>=? AND day<=? GROUP BY day').bind(from14, td).all<{ d: string; s: number }>(),
    smartInsights(env, now), findNotes(env, { limit: 8 }), listDated(env), datedItems(env), monthlyTrend(env, now), pomoActive(env).then(async (active) => ({ active, text: await pomoStatus(env, now) })),
    env.DB.prepare('SELECT id,day,amount,category,note FROM expenses ORDER BY id DESC LIMIT 12').all<{ id: number; day: string; amount: number; category: string; note: string }>(),
    env.DB.prepare('SELECT id,day,text,mood FROM journal ORDER BY id DESC LIMIT 6').all<{ id: number; day: string; text: string; mood: number | null }>(),
    env.DB.prepare('SELECT id,who,amount,note FROM ledger WHERE settled=0 ORDER BY id DESC LIMIT 15').all<{ id: number; who: string; amount: number; note: string }>(),
    env.DB.prepare('SELECT id,name,relation FROM people ORDER BY name LIMIT 40').all<{ id: number; name: string; relation: string }>(),
  ]);
  const byDay = new Map(daily.results.map((r) => [r.d, r.s]));
  const last14 = Array.from({ length: 14 }, (_, i) => { const d = dayAdd(from14, i); return { day: d, amount: byDay.get(d) ?? 0 }; });
  return { today: td, tasks: tasks.results, habits, spend: { ...spend, budget: Number(budget) || 0, byCategory: cat.results.map((r) => ({ category: r.c, amount: r.s })), last14 }, birthdays: bdays, goals: goals.results, cardsDue: cards, ledger, lists, insights, dated, datedItems: datedList, months: trend, monthsNote: trendLine(trend), pomo, notes: notes.map((n) => ({ id: n.id, kind: n.kind, text: n.text, tags: n.tags.trim(), pinned: !!n.pinned })),
    recentExpenses: recentSpend.results, diary: diary.results.map((j) => ({ id: j.id, day: j.day, mood: j.mood, text: j.text.slice(0, 160) })), ledgerItems: ledgerRows.results, people: folks.results };
}

/** Structured "Aaj" card for the dashboard Home tab (v4.8): the same facts as dayPlan, as data, so the page can draw them. Read-only, no AI call. */
export async function todayBrief(env: Env, now = Date.now(), withCalendar = true) {
  const td = istParts(now).day;
  const r = istDayRange(0, 1, new Date(now));
  const [rem, tasks, habits, bdays, cards, spend, budget] = await Promise.all([
    env.DB.prepare('SELECT id,text,due_at FROM reminders WHERE done=0 AND due_at>=? AND due_at<? ORDER BY due_at LIMIT 8').bind(r.from, r.to).all<{ id: number; text: string; due_at: number }>(),
    env.DB.prepare('SELECT id,title,due_day,prio,tag FROM tasks WHERE done=0 AND (due_day<=? OR due_day IS NULL) ORDER BY (due_day IS NULL), due_day, prio, id LIMIT 8').bind(td).all<TaskRow>(),
    habitRows(env, now), upcomingBirthdays(env, now, 3), cardsDue(env, now), spendNow(env, td), getSetting(env, 'pref_monthly_budget'),
  ]);
  let calendar: { status: 'ok' | 'off' | 'error' | 'skipped'; events: string[] } = { status: 'skipped', events: [] };
  if (withCalendar) {
    try { calendar = { status: 'ok', events: (await eventLines(env, r.from, r.to)).slice(0, 8).map((x) => clean(x, 120)) }; }
    catch (e) { calendar = { status: e instanceof GoogleNotConnected ? 'off' : 'error', events: [] }; }
  }
  const nowMs = now;
  const next = rem.results.find((x) => x.due_at >= nowMs);
  return {
    day: td, label: fmtDay(td), calendar,
    reminders: rem.results.map((x) => ({ id: x.id, text: clean(x.text, 80), time: formatISTShort(x.due_at), past: x.due_at < nowMs })),
    next: next ? { text: clean(next.text, 80), time: formatISTShort(next.due_at) } : null,
    tasks: tasks.results.map((t) => ({ id: t.id, title: clean(t.title, 100), due: t.due_day, overdue: !!t.due_day && t.due_day < td, urgent: t.prio === 1 })),
    habitsPending: habits.filter((h) => !h.doneToday).map((h) => clean(h.name, 40)).slice(0, 8),
    habitsTotal: habits.length,
    birthdays: bdays.map((b) => ({ name: clean(b.name, 40), days: b.days, turns: b.turns })),
    cardsDue: cards,
    spend: { today: spend.today, month: spend.month, budget: Number(budget) || 0 },
  };
}
