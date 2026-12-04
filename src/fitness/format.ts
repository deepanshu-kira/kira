// Phase 16: plain-text answers for fitness (Telegram, tools, briefs). Arithmetic only, no AI.
import type { Env } from '../types.ts';
import { dayAdd, daysBetween, fmtDay } from '../life/logic.ts';
import { bodySeries, loadFit, type DayView } from './store.ts';

export const NOT_LINKED = 'Fitness app abhi KIRA se juda nahi hai. Dashboard (/dashboard/) par /pair se judo, fir phone par KIRA ka /fitness/ page ek baar kholo.';
const ago = (ms: number, now: number): string => {
  const h = Math.round((now - ms) / 3_600_000);
  return h < 1 ? 'abhi' : h < 48 ? `${h} ghante pehle` : `${Math.round(h / 24)} din pehle`;
};
const modeWord: Record<string, string> = { road: 'safar (road)', hotel: 'hotel', rest: 'aaram' };

export function todayText(v: DayView | null, today: string, now = Date.now()): string {
  if (!v) return NOT_LINKED;
  const head = `💪 Fitness | ${fmtDay(today)}`;
  if (!v.hasPlan) return `${head}\nAaj ka plan app se sync nahi hua (aakhri sync ${ago(v.syncedAt, now)}). Phone par /fitness/ ek baar kholo.`;
  const done = v.tasks.filter((t) => t.d).length, total = v.tasks.length;
  const lines = [head];
  if (modeWord[v.mode]) lines.push(`🧳 Aaj ${modeWord[v.mode]} mode hai.`);
  lines.push(`✅ Kaam ${done}/${total} | 💧 Paani ${v.water}/${v.waterGoal} | 🍽 ${v.eat}/${v.goalKcal} kcal | 🥚 ${v.protein}/${v.goalProtein} g protein`);
  if (v.workout) lines.push(`🏋️ Workout ${v.woDone ? '(ho gaya ✓)' : '(baaki)'}: ${v.workout.t}, ~${v.workout.kc} kcal, ${v.workout.it.length} exercise`);
  const left = v.tasks.filter((t) => !t.d);
  if (left.length) lines.push('Baaki kaam:\n' + left.slice(0, 10).map((t) => `- [${t.id}] ${t.t}`).join('\n'));
  else if (total) lines.push('Aaj ke saare kaam ho gaye, shabaash Boss! 🎉');
  const cu = v.customs.filter((c) => !c.d);
  if (cu.length) lines.push('Apne kaam: ' + cu.slice(0, 5).map((c) => c.t).join(', '));
  if (v.streak) lines.push(`🔥 Streak ${v.streak} din (best ${v.best})`);
  if (v.pending) lines.push(`(⏳ ${v.pending} entry app mein judna baaki, app kholte hi jud jayengi)`);
  return lines.join('\n');
}

export function workoutText(v: DayView | null, today: string): string {
  if (!v) return NOT_LINKED;
  if (!v.hasPlan) return 'Aaj ka plan sync nahi hua. Phone par /fitness/ ek baar kholo.';
  if (!v.workout) return `🧘 ${fmtDay(today)}: aaj poora workout nahi hai (aaram/stretch ya safar ka din). Walk aur paani na bhoolna.`;
  const w = v.workout;
  return `🏋️ ${fmtDay(today)} | ${w.t}${v.woDone ? ' (ho gaya ✓)' : ''}\n~${w.kc} kcal\n` + w.it.map((e, i) => `${i + 1}. ${e.n}${e.s ? ` x${e.s}` : ''}`).join('\n') + '\nTimer ke saath chalane ke liye /fitness/ kholo.';
}

export function mealsText(v: DayView | null, today: string): string {
  if (!v) return NOT_LINKED;
  if (!v.hasPlan || !v.meals.length) return 'Aaj ka meal plan sync nahi hua. Phone par /fitness/ ek baar kholo.';
  const lines = v.meals.map((m) => `${m.d ? '✓' : '·'} [${m.id}] ${m.t}: ${m.x} (${m.k} kcal, ${m.p} g)`);
  const ex = v.extras.length ? `\nExtra: ${v.extras.map((x) => `${x.n || 'khana'} ${x.k}`).join(', ')}` : '';
  return `🍽 ${fmtDay(today)} ke meals\n${lines.join('\n')}${ex}\nKha liya ${v.eat}/${v.goalKcal} kcal, protein ${v.protein}/${v.goalProtein} g`;
}

export async function weekText(env: Env, today: string): Promise<string> {
  const f = await loadFit(env);
  if (!f?.plan) return NOT_LINKED;
  const rows: string[] = [];
  const pcs: number[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = dayAdd(today, -i), h = f.plan.hist[d];
    if (!h) continue;
    pcs.push(h.pc);
    rows.push(`${fmtDay(d)}: ${h.pc}%${h.e ? ` | ${h.e} kcal` : ''}${h.wa ? ` | 💧${h.wa}` : ''}`);
  }
  if (!rows.length) return 'Is hafte ka koi fitness aankda sync nahi hua. Phone par /fitness/ kholo.';
  const avg = Math.round(pcs.reduce((a, b) => a + b, 0) / pcs.length), good = pcs.filter((p) => p >= 70).length;
  return `📊 Pichhle 7 din (app ke aankde)\n${rows.join('\n')}\nAverage ${avg}% | ${good}/${pcs.length} din 70% ya zyada | streak ${f.plan.top.sk} din`;
}

export async function progressText(env: Env, today: string): Promise<string> {
  const { points, target } = await bodySeries(env);
  const ws = points.filter((p) => p.w !== null), ks = points.filter((p) => p.k !== null);
  if (!ws.length && !ks.length) return 'Abhi weight ya kamar ka koi record nahi. /weight 73.5 96 se likho (weight, kamar).';
  const out = ['⚖️ Weight aur kamar'];
  const sgn = (n: number, u: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n * 10) / 10)} ${u}`;
  if (ws.length) {
    const a = ws[0], b = ws[ws.length - 1];
    out.push(ws.length > 1 ? `Weight: ${a.w} kg (${fmtDay(a.day)}) → ${b.w} kg (${fmtDay(b.day)}), ${sgn(b.w! - a.w!, 'kg')}` : `Weight: ${b.w} kg (${fmtDay(b.day)})`);
    const win = ws.filter((p) => daysBetween(p.day, today) <= 14);
    if (win.length > 1) {
      const span = daysBetween(win[0].day, win[win.length - 1].day);
      if (span >= 4) {
        const perWeek = ((win[win.length - 1].w! - win[0].w!) / span) * 7;
        out.push(`Pichhle ${span} din ki raftaar: ${sgn(perWeek, 'kg/hafta')}`);
        if (target > 0 && b.w! > target && perWeek < -0.05) out.push(`Target ${target} kg: ${Math.round((b.w! - target) * 10) / 10} kg baaki, isi raftaar se lagbhag ${Math.ceil((b.w! - target) / -perWeek)} hafte (sirf andaza).`);
        else if (target > 0 && b.w! > target) out.push(`Target ${target} kg: ${Math.round((b.w! - target) * 10) / 10} kg baaki. Abhi weight neeche nahi ja raha, 1-2 hafte aur dekhte hain.`);
      }
    }
  }
  if (ks.length) {
    const a = ks[0], b = ks[ks.length - 1];
    out.push(ks.length > 1 ? `Kamar: ${a.k} → ${b.k} cm, ${sgn(b.k! - a.k!, 'cm')}` : `Kamar: ${b.k} cm (${fmtDay(b.day)})`);
  }
  return out.join('\n');
}
