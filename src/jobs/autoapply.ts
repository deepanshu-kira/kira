import type { Env } from '../types.ts';
import { getSetting, setSetting } from '../db.ts';
import type { JobRow } from './store.ts';
import { listSessions, SESSION_SITES, siteOf } from './sessions.ts';
import { applyRoute, autoSkipReason, cleanList, cleanOff, platformOf, type AutoRules } from './platforms.ts';

// Auto apply settings (on/off, minimum match, per-day cap). The dashboard button, the /jobs auto command and the GitHub job finder all read the same
// three settings, so one switch controls everything. Default is OFF: KIRA never applies anywhere until Boss turns it on.
export const AUTO_HOSTS = ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co'] as const;
export const AUTO_DEFAULTS = { enabled: false, min: 70, limit: 15 } as const;
const DAY = 86_400_000;

// "Auto apply abhi chalao" (src/jobs/autorun.ts) stores the time it was pressed; for NOW_WINDOW_MS that gives the finder permission for ONE run.
export const NOW_KEY = 'jobs_auto_now';
export const NOW_WINDOW_MS = 90 * 60_000;
export async function autoNowActive(env: Env, now = Date.now()): Promise<boolean> {
  const at = Number(await getSetting(env, NOW_KEY));
  return Number.isFinite(at) && at > 0 && now - at >= 0 && now - at < NOW_WINDOW_MS;
}

// "Test run": the pipeline fills the forms but never presses Submit (Boss sees what would happen). Set together with NOW_KEY, cleared with it.
export const DRY_KEY = 'jobs_auto_dry';
export interface AutoApplyConfig { enabled: boolean; min: number; limit: number; off: string[]; block: string[]; words: string[] }
const csv = (v: string | null | undefined): string[] => cleanList(v ?? '', 40, 60);

const clampTo = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v))));
const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };

/** True only for https links on the company forms the pipeline can fill in (Greenhouse, Lever). Everything else stays a manual apply. */
export function autoSupported(link: string): boolean {
  try { const u = new URL(link); return u.protocol === 'https:' && (AUTO_HOSTS as readonly string[]).includes(u.hostname); } catch { return false; }
}

export async function getAutoApply(env: Env): Promise<AutoApplyConfig> {
  const [on, min, limit, off, block, words] = await Promise.all([getSetting(env, 'jobs_auto_on'), getSetting(env, 'jobs_auto_min'), getSetting(env, 'jobs_auto_limit'), getSetting(env, 'jobs_auto_off'), getSetting(env, 'jobs_auto_block'), getSetting(env, 'jobs_auto_words')]);
  return { enabled: on === '1', min: clampInt(min, 1, 100, AUTO_DEFAULTS.min), limit: clampInt(limit, 1, 50, AUTO_DEFAULTS.limit), off: cleanOff(off ?? ''), block: cleanList(block ?? '', 40, 60, 2), words: csv(words) };
}

/** Saves only the fields that were sent; bad values are ignored. Returns the new settings. */
export async function saveAutoApply(env: Env, patch: { enabled?: unknown; min?: unknown; limit?: unknown; off?: unknown; block?: unknown; words?: unknown }): Promise<AutoApplyConfig> {
  if (patch.off !== undefined) await setSetting(env, 'jobs_auto_off', cleanOff(patch.off).join(','));
  if (patch.block !== undefined) await setSetting(env, 'jobs_auto_block', cleanList(patch.block, 40, 60, 2).join(','));
  if (patch.words !== undefined) await setSetting(env, 'jobs_auto_words', cleanList(patch.words, 40, 30).join(','));
  if (typeof patch.enabled === 'boolean') await setSetting(env, 'jobs_auto_on', patch.enabled ? '1' : '0');
  if (patch.min !== undefined && Number.isFinite(Number(patch.min))) await setSetting(env, 'jobs_auto_min', String(clampTo(patch.min, 1, 100)));
  if (patch.limit !== undefined && Number.isFinite(Number(patch.limit))) await setSetting(env, 'jobs_auto_limit', String(clampTo(patch.limit, 1, 50)));
  return getAutoApply(env);
}

/** Jobs auto applied in the last 24 hours (the daily cap counts these). */
export async function autoAppliedToday(env: Env, now = Date.now()): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE note='auto applied' AND applied_at>=?").bind(now - DAY).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/** Supported company form, or a job on a site Boss has logged in to (its saved session is used). */
export const autoAllowed = (link: string, sites: string[]): boolean => autoSupported(link) || (siteOf(link) !== null && sites.includes(siteOf(link)!));

/** Jobs from earlier runs that are still NEW, match the limit and have a supported form: the pipeline works through them first. Best match first. */
export async function autoBacklog(env: Env, min: number, max: number, sites: string[] = [], rules: AutoRules = { off: [], block: [], words: [] }): Promise<Pick<JobRow, 'id' | 'title' | 'company' | 'apply_link' | 'match_pct'>[]> {
  if (max < 1) return [];
  const likes = [...AUTO_HOSTS, ...sites.flatMap((k) => SESSION_SITES[k]?.hosts ?? [])].map((h) => `apply_link LIKE 'https://${h}/%'`).join(' OR ');
  const { results } = await env.DB.prepare(`SELECT id,title,company,apply_link,match_pct FROM jobs WHERE status='new' AND match_pct>=? AND (${likes}) ORDER BY match_pct DESC, first_seen DESC LIMIT ?`)
    .bind(min, Math.min(100, max * 3)).all<Pick<JobRow, 'id' | 'title' | 'company' | 'apply_link' | 'match_pct'>>();
  return results.filter((j) => autoAllowed(j.apply_link, sites) && !autoSkipReason(j, rules)).slice(0, max);
}

/** Everything the pipeline needs in one call: switch, minimum match, how many it may still apply to today, and the old jobs waiting. */
export async function autoPlan(env: Env, now = Date.now()) {
  const saved = await getAutoApply(env);
  const pressed = await autoNowActive(env, now);
  const cfg = { ...saved, enabled: saved.enabled || pressed }; // "Auto apply abhi chalao" gives ONE run permission without touching the saved switch
  const done = await autoAppliedToday(env, now);
  const left = Math.max(0, cfg.limit - done);
  const sites = (await listSessions(env)).map((x) => x.site);
  const dry = pressed && (await getSetting(env, DRY_KEY)) === '1';
  return { ...cfg, now: pressed, dry, applied_today: done, left, sites, backlog: cfg.enabled && left ? await autoBacklog(env, cfg.min, left, sites, cfg) : [] };
}

export function autoText(c: AutoApplyConfig, done: number): string {
  return `Auto apply: ${c.enabled ? 'CHALU' : 'band'} | kam se kam match ${c.min}% | roz max ${c.limit} | aaj tak (24 ghante) ${done} apply hue\nGreenhouse/Lever forms par seedha chalta hai; Naukri jaisi login wali site par tab jab ek baar login save ho (jobs/login_once.py). LinkedIn par nahi chalta.`;
}

export interface PreviewRow { id: number; title: string; company: string; match_pct: number; source: string; label: string; mode: string; skip: string | null }
/** "Ab kya hoga": the best NEW jobs and exactly what auto apply would do with each (apply / waits for a login / manual / skipped by Boss's rules and why). Nothing is changed. */
export async function autoPreview(env: Env, limit = 25): Promise<{ rows: PreviewRow[]; will_apply: number }> {
  const [cfg, sessions] = await Promise.all([getAutoApply(env), listSessions(env)]);
  const sites = sessions.map((x) => x.site);
  const { results } = await env.DB.prepare("SELECT id,title,company,source,apply_link,match_pct FROM jobs WHERE status='new' AND match_pct>=? ORDER BY match_pct DESC, first_seen DESC LIMIT ?")
    .bind(cfg.min, Math.min(60, limit * 2)).all<{ id: number; title: string; company: string; source: string; apply_link: string; match_pct: number }>();
  let will = 0;
  const rows = results.map((j) => {
    const r = applyRoute(j.apply_link, j.source, sites, cfg.off);
    const skip = autoSkipReason(j, cfg);
    if (r.mode === 'auto' && !skip && autoAllowed(j.apply_link, sites)) will += 1;
    return { id: j.id, title: j.title, company: j.company, match_pct: j.match_pct, source: j.source, label: r.label, mode: r.mode === 'off' ? 'off' : skip ? 'skip' : r.mode, skip };
  }).slice(0, limit);
  return { rows, will_apply: Math.min(will, cfg.limit) };
}
export { platformOf };
