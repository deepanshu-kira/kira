// Phase 16: fitness lines for the morning and night briefs. Plain code, a handful of D1 reads (no AI, no Google).
import type { Env } from '../types.ts';
import { dayAdd } from '../life/logic.ts';
import { istParts } from '../friday/schedule.ts';
import { dayView, loadFit } from './store.ts';

const STALE_MS = 3 * 86_400_000;

/** Returns '' when fitness is not linked yet, so a brief without it looks exactly as before. */
export async function fitMorningLines(env: Env, now = Date.now()): Promise<string> {
  const d = istParts(now).day;
  const f = await loadFit(env);
  if (!f) return '';
  if (now - f.syncedAt > STALE_MS) return '💪 Fitness: app 3+ din se sync nahi hua. Phone par /fitness/ ek baar kholo, tab main aaj ka plan bata paungi.';
  const v = await dayView(env, d);
  if (!v?.hasPlan) return '';
  const y = f.plan?.hist[dayAdd(d, -1)];
  const out = ['💪 Fitness aaj'];
  out.push(v.workout ? `🏋️ ${v.workout.t} (~${v.workout.kc} kcal)` : '🧘 Aaj poora workout nahi: walk, stretch, paani.');
  const first = v.meals.find((m) => !m.d);
  if (first) out.push(`🍳 ${first.t}: ${first.x}`);
  out.push(`🎯 ${v.goalKcal} kcal, ${v.goalProtein} g protein, ${v.waterGoal} glass paani${y ? ` | kal ${y.pc}% kaam hue` : ''}${v.streak ? ` | 🔥 ${v.streak} din streak` : ''}`);
  return out.join('\n');
}

export async function fitNightLines(env: Env, now = Date.now()): Promise<string> {
  const d = istParts(now).day;
  const f = await loadFit(env);
  if (!f || now - f.syncedAt > STALE_MS) return '';
  const v = await dayView(env, d);
  if (!v?.hasPlan) return '';
  const left = v.tasks.filter((t) => !t.d);
  const out = ['💪 Fitness aaj'];
  out.push(`✅ ${v.tasks.length - left.length}/${v.tasks.length} kaam | 💧 ${v.water}/${v.waterGoal} | 🍽 ${v.eat}/${v.goalKcal} kcal`);
  if (left.length) out.push('Baaki: ' + left.slice(0, 4).map((t) => t.t).join(' | '));
  const tm = f.plan?.days[dayAdd(d, 1)];
  if (tm?.w) out.push(`Kal: ${tm.w.t}`);
  return out.join('\n');
}
