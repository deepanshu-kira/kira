// Phase 16 Telegram commands for the fitness plan. Plain code, no AI call (instant, works even when the AI quota is over).
import type { Env } from '../types.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { istParts } from '../friday/schedule.ts';
import { addCustom, logFood, logWater, logWeight, markTask, setNudge } from './actions.ts';
import { mealsText, progressText, todayText, weekText, workoutText } from './format.ts';
import { dayView } from './store.ts';

export const FIT_HELP = `Fitness (Deepanshu Fitness System, sab bina AI ke):
/fit - aaj ka plan aur haal | /fit week | /fit progress | /fit link
/workout - aaj ka workout | /meals - aaj ke meals
/water [glass] - paani likho (default 1) | /weight 73.5 [kamar 96]
/ate 300 paneer wrap [p20] - extra khana (kcal, optional protein p20)
/fdone wa - kaam ho gaya (id ya naam ka shabd) | /ftask kal ke liye dumbbell nikalo
/fitnudge 19:30 - shaam ka yaad dilana (17:00-22:00) | /fitnudge off
Timer wala poora app: KIRA ka /fitness/ page (dashboard ke Fitness tab se bhi khulta hai).`;

/** Returns the reply text, or null when `text` is not one of these commands. */
export async function fitCommand(env: Env, text: string, now = Date.now()): Promise<string | null> {
  const raw = text.trim();
  if (!raw.startsWith('/')) return null;
  const first = raw.split(/\s+/)[0];
  const cmd = first.toLowerCase().replace(/@\w+$/, '');
  const arg = raw.slice(first.length).trim();
  const words = arg ? arg.split(/\s+/) : [];
  const day = istParts(now).day;
  try {
    switch (cmd) {
      case '/fit': {
        const sub = (words[0] ?? '').toLowerCase();
        if (sub === 'help') return FIT_HELP;
        if (sub === 'week') return await weekText(env, day);
        if (sub === 'progress') return await progressText(env, day);
        if (sub === 'link') return `Fitness app: ${env.PUBLIC_URL}/fitness/ (pehle dashboard se juda hona chahiye)`;
        return todayText(await dayView(env, day), day, now) + '\n\n/fit help = saare fitness commands';
      }
      case '/workout': return workoutText(await dayView(env, day), day);
      case '/meals': return mealsText(await dayView(env, day), day);
      case '/water': return await logWater(env, words[0] ?? 1, now);
      case '/weight': {
        const nums = words.map((w) => w.toLowerCase()).filter((w) => w !== 'kamar' && w !== 'waist');
        if (!nums.length) throw new ToolRefusal('Aise likho: /weight 73.5 ya /weight 73.5 kamar 96');
        return await logWeight(env, nums[0], nums[1], now);
      }
      case '/ate': {
        const m = /^(\d+(?:[.,]\d+)?)\s*(?:kcal|cal)?\s*(.*)$/i.exec(arg);
        if (!m) throw new ToolRefusal('Aise likho: /ate 300 paneer wrap p20  (300 kcal, 20 g protein)');
        let name = m[2], protein: string | undefined;
        const p = /(?:^|\s)p:?(\d+)\b/i.exec(name);
        if (p) { protein = p[1]; name = name.replace(p[0], ' ').trim(); }
        return await logFood(env, name, m[1].replace(',', '.'), protein, now);
      }
      case '/fdone': return await markTask(env, arg, now);
      case '/ftask': return await addCustom(env, arg, now);
      case '/fitnudge': return await setNudge(env, arg);
      default: return null;
    }
  } catch (e) {
    if (e instanceof ToolRefusal) return e.message;
    throw e;
  }
}
