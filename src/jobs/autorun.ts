import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import { proactive } from '../friday/notify.ts';
import { dispatchConfigured } from '../shorts/dispatch.ts';
import { autoNowActive, autoPlan, DRY_KEY, NOW_KEY, NOW_WINDOW_MS } from './autoapply.ts';
import { loadProfile } from './profile.ts';
import { loadResumeFile } from './resumefile.ts';
import { triggerJobFinder } from './dispatch.ts';

// v5.18 "Auto apply abhi chalao": one run on demand. The button (dashboard) or "/jobs auto run" (Telegram) starts the job finder with a one-run
// permission (the saved ON/OFF switch is NOT changed). The pipeline then reports what happened (applied / left for manual / why not); the Worker
// keeps the last report for the dashboard and sends the same summary to Telegram. Minimum match and the daily cap still apply.
const LAST_KEY = 'jobs_auto_last';

export type Outcome = 'applied' | 'manual' | 'error';
export interface AutoItem { company: string; title: string; match: number; outcome: Outcome; note: string }
export interface AutoResult { ts: number; dry?: boolean; manual_run: boolean; applied: number; manual: number; error: number; found: number; reason: string; items: AutoItem[] }

const t = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const count = (v: unknown, max = 500) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
const isOutcome = (v: unknown): v is Outcome => v === 'applied' || v === 'manual' || v === 'error';

export async function markAutoNow(env: Env, now = Date.now()): Promise<void> { await setSetting(env, NOW_KEY, String(now)); }
export async function clearAutoNow(env: Env): Promise<void> { await setSetting(env, NOW_KEY, ''); await setSetting(env, DRY_KEY, ''); }
export { autoNowActive, NOW_WINDOW_MS };

/** The pipeline's report (untrusted): fixed fields only, short strings, at most 40 job lines. Returns null for junk. */
export function cleanResult(raw: any, now = Date.now()): AutoResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const items: AutoItem[] = (Array.isArray(raw.items) ? raw.items : []).slice(0, 40).filter((i: any) => i && typeof i === 'object' && isOutcome(i.outcome) && t(i.company, 80))
    .map((i: any) => ({ company: t(i.company, 80), title: t(i.title, 120), match: count(i.match, 100), outcome: i.outcome as Outcome, note: t(i.note, 120) }));
  const sum = (o: Outcome) => items.filter((i) => i.outcome === o).length;
  return {
    ts: now, ...(raw.dry === true ? { dry: true } : {}), manual_run: raw.manual_run === true,
    applied: Math.max(count(raw.applied), sum('applied')), manual: Math.max(count(raw.manual), sum('manual')), error: Math.max(count(raw.error), sum('error')),
    found: count(raw.found), reason: t(raw.reason, 200), items,
  };
}

export async function getAutoResult(env: Env): Promise<AutoResult | null> {
  try { const v = JSON.parse((await getSetting(env, LAST_KEY)) || 'null'); return v && typeof v === 'object' && typeof v.ts === 'number' ? v as AutoResult : null; } catch { return null; }
}

const ICON: Record<Outcome, string> = { applied: 'APPLIED', manual: 'khud apply karo', error: 'check karo' };

/** The same sentences for Telegram and the dashboard. */
export function resultText(r: AutoResult, max = 10): string {
  const head = r.reason && !r.items.length
    ? `Auto apply nahi chala, Boss: ${r.reason}`
    : r.dry
      ? `TEST run (kuch submit nahi hua): ${r.items.filter((i) => i.outcome === 'manual').length} form check kiye.`
      : `Auto apply ka result: ${r.applied} apply ho gaye${r.manual ? `, ${r.manual} aapko khud karne hain (captcha/extra sawal/login)` : ''}${r.error ? `, ${r.error} mein gadbad (dobara check karo)` : ''}.`;
  const lines = r.items.slice(0, max).map((i) => `${i.outcome === 'applied' ? '[OK]' : i.outcome === 'manual' ? '[khud]' : '[!]'} ${i.company} (${i.title}) ${i.match}% - ${i.note || ICON[i.outcome]}`);
  const more = r.items.length > max ? `\n...aur ${r.items.length - max} dashboard ke Jobs tab mein.` : '';
  const none = !r.items.length && !r.reason ? `\nKoi naya job nahi mila jo ${r.found ? 'form se apply ho sake' : 'match aur form dono par khara utre'}. Finder agle run mein phir dekhega.` : '';
  const tail = r.manual ? '\nJo khud karne hain woh dashboard > Jobs mein "Queue mein" hain.' : '';
  return `${head}${lines.length ? '\n' + lines.join('\n') : ''}${more}${none}${tail}`;
}

/** Saves the report, ends the "chal raha hai" state and sends it to Telegram (nothing is sent for a scheduled run that did nothing). */
export async function saveAutoResult(env: Env, raw: unknown, now = Date.now()): Promise<AutoResult | null> {
  const r = cleanResult(raw, now);
  if (!r) return null;
  const pressed = await autoNowActive(env, now);
  r.manual_run = r.manual_run || pressed;
  await setSetting(env, LAST_KEY, JSON.stringify(r));
  if (pressed) await clearAutoNow(env);
  if (r.manual_run || r.applied || r.manual || r.error) await proactive(env, 'jobs', resultText(r), 'normal').catch(() => 'held');
  return r;
}

/** What must be saved before the pipeline can apply (a PDF resume and name / email / phone). */
export async function autoMissing(env: Env): Promise<string[]> {
  const [pdf, { profile }] = await Promise.all([loadResumeFile(env), loadProfile(env)]);
  return [!pdf && 'PDF resume', !profile.name && 'naam', !profile.email && 'email', !profile.phone && 'phone'].filter(Boolean) as string[];
}

/** The button: checks the basics, gives this one run permission, starts the finder. Never throws; returns a sentence for Boss. */
export async function runAutoNow(env: Env, now = Date.now(), dry = false): Promise<{ ok: boolean; message: string }> {
  if (!dispatchConfigured(env)) return { ok: false, message: 'GITHUB_TOKEN aur GITHUB_REPO (owner/repo) Worker secrets set karo, tab yeh button chalega.' };
  const missing = await autoMissing(env);
  if (missing.length) return { ok: false, message: `Pehle bharo: ${missing.join(', ')} (dashboard > Jobs > Profile).` };
  if (await autoNowActive(env, now)) return { ok: false, message: 'Auto apply abhi chal raha hai. Result aate hi yahin aur Telegram par bata dungi.' };
  const plan = await autoPlan(env, now);
  if (plan.left < 1 && !dry) return { ok: false, message: `Aaj ki limit (${plan.limit} apply) poori ho chuki. /jobs auto limit 25 se badha sakte ho, ya kal chalao.` };
  await markAutoNow(env, now);
  if (dry) await setSetting(env, DRY_KEY, '1');
  const r = await triggerJobFinder(env);
  if (!r.ok) { await clearAutoNow(env); return r; }
  if (dry) return { ok: true, message: `TEST run shuru: ${plan.min}%+ match ke jobs ke form bhare jayenge par Submit KUCH nahi hoga. 10-25 minute lagte hain; result yahin aayega.` };
  return { ok: true, message: `Auto apply shuru: ${plan.min}%+ match, aaj ${plan.left} tak apply honge. 10-25 minute lagte hain; result yahin aur Telegram par aayega.` };
}
