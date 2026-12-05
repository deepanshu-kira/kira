import type { Tool } from '../tools/registry.ts';
import { coinFlip } from './coin_flip.ts';
import { calculator } from './calculator.ts';
import { unitConvert } from './unit_convert.ts';
import { dateCalc, countdown, ageCalc, worldTime, timeConvert } from './timeskills.ts';
import { financeTools } from './finance.ts';
import { everydayTools } from './everyday.ts';
import { marketTools } from './market.ts';
import { webTools } from './web.ts';
import { hindiTools } from './hindi.ts';
import { textTools } from './textkit.ts';
import { healthTools } from './health.ts';
import { youtubeSkills } from './youtube.ts';
import { capabilities } from './capabilities.ts';
import { planningTools } from './planning.ts';

/** Safety gate for plug-in skills. Throws at startup (and in tests) if a skill breaks the rules. */
export function checkSkills(list: Tool[]): Tool[] {
  const seen = new Set<string>();
  for (const t of list) {
    if (!/^skill_[a-z0-9_]{1,40}$/.test(t.name)) throw new Error(`skill "${t.name}": name must look like skill_something`);
    // v5.0: skills may also change things (L2 = approval card, L3 = small own-data change). Never money: an L2/L3 skill whose name is about payments, banks, UPI or trading is refused (read-only L0/L1 helpers such as a password generator are fine).
    if (!['L0', 'L1', 'L2', 'L3'].includes(t.level)) throw new Error(`skill "${t.name}": level must be L0, L1, L2 or L3`);
    if ((t.level === 'L2' || t.level === 'L3') && /(upi|pay|bank|otp|password|passwd|order|trade|transfer|stockky)/.test(t.name)) throw new Error(`skill "${t.name}": money / security names are not allowed`);
    if (seen.has(t.name)) throw new Error(`skill "${t.name}": duplicate name`);
    seen.add(t.name);
  }
  return list;
}

// To add a skill: create src/skills/<name>.ts, import it here and add it to this list.
export const skillTools: Tool[] = checkSkills([
  capabilities, calculator, unitConvert, dateCalc, countdown, ageCalc, worldTime, timeConvert,
  ...financeTools, ...everydayTools, ...marketTools, ...webTools, ...hindiTools, ...textTools, ...healthTools, ...youtubeSkills, ...planningTools, coinFlip,
]);

/** Cheap harmless helpers every specialist agent may use; the General agent sees all skills. */
export const SHARED_SKILLS = ['skill_capabilities', 'skill_calculator', 'skill_unit_convert', 'skill_date_calc', 'skill_world_time', 'skill_market_status', 'skill_hindi_date'];
/** Extra skills for one specialist. */
export const AGENT_SKILLS: Record<string, string[]> = {
  stock: ['skill_percent', 'skill_position_size', 'skill_profit_loss', 'skill_avg_price', 'skill_compound', 'skill_sip', 'skill_cagr', 'skill_target_levels', 'skill_currency', 'skill_crypto'],
  tube: ['skill_text_stats', 'skill_pick_one', 'skill_translate', 'skill_yt_tags', 'skill_yt_hashtags', 'skill_yt_check', 'skill_yt_chapters', 'skill_yt_caption_draft', 'skill_yt_best_time'],
  scout: ['skill_wiki', 'skill_weather', 'skill_currency', 'skill_define', 'skill_pincode', 'skill_ifsc'],
  phone: ['skill_timestamp'],
  life: ['skill_decision_matrix', 'skill_focus_plan', 'skill_bmi', 'skill_calories', 'skill_water', 'skill_percent', 'skill_number_words', 'skill_pick_one'],
};
