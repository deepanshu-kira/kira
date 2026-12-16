import type { Env } from '../types.ts';
import { getSetting } from '../db.ts';

// v5.16 Jobs: D1 storage for the job finder's results and Boss's application tracking.
export const STATUSES = ['new', 'queued', 'applied', 'replied', 'interview', 'offer', 'rejected', 'ignored'] as const;
export type JobStatus = typeof STATUSES[number];
export const isStatus = (s: unknown): s is JobStatus => typeof s === 'string' && (STATUSES as readonly string[]).includes(s);

export interface JobRow {
  id: number; key: string; title: string; company: string; location: string; salary: string; source: string; apply_link: string; posted: string;
  match_pct: number; skills: string; description: string; status: JobStatus; note: string; notified: number;
  first_seen: number; updated_at: number; applied_at: number | null; followup_at: number | null;
}
export interface IncomingJob {
  key: string; title: string; company: string; location: string; salary: string; source: string; apply_link: string; posted: string;
  match_pct: number; skills: string; description: string;
}

const DAY = 86_400_000;
export const FOLLOWUP_DAYS = 7;
export const MAX_INGEST = 60;

const s = (v: unknown, max: number) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

/** Stable id for a job: company + title, lower case, letters and digits only. The same job from two runs (or two sites) is one row. */
export function jobKey(company: string, title: string): string {
  return `${company}${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 160);
}

/** Checks one job from the pipeline. Returns null for junk (no title/company). Links must be http(s): the dashboard opens them. */
export function cleanIncoming(raw: any): IncomingJob | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = s(raw.title, 160), company = s(raw.company, 120);
  if (!title || !company) return null;
  const link = s(raw.apply_link, 600);
  const pct = Math.round(Number(raw.match_pct));
  return {
    key: jobKey(company, title), title, company, location: s(raw.location, 120), salary: s(raw.salary, 80), source: s(raw.source, 40),
    apply_link: /^https?:\/\//i.test(link) ? link : '', posted: s(raw.posted, 30), match_pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
    skills: s(raw.skills, 300), description: s(raw.description, 600),
  };
}

/** Adds new jobs; a job that already exists is left exactly as it is (its status is Boss's work). */
export async function upsertJobs(env: Env, raws: unknown[], now = Date.now()): Promise<{ added: number; seen: number; skipped: number }> {
  const jobs = raws.slice(0, MAX_INGEST).map(cleanIncoming).filter((j): j is IncomingJob => !!j);
  const skipped = raws.length - jobs.length;
  if (!jobs.length) return { added: 0, seen: 0, skipped };
  const res = await env.DB.batch(jobs.map((j) => env.DB.prepare(
    'INSERT OR IGNORE INTO jobs(key,title,company,location,salary,source,apply_link,posted,match_pct,skills,description,status,notified,first_seen,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)',
  ).bind(j.key, j.title, j.company, j.location, j.salary, j.source, j.apply_link, j.posted, j.match_pct, j.skills, j.description, 'new', now, now)));
  const added = res.reduce((n: number, r: any) => n + Number(r.meta?.changes ?? 0), 0);
  return { added, seen: jobs.length - added, skipped };
}

export interface JobFilter { status?: string; minMatch?: number; q?: string; limit?: number }

export async function listJobs(env: Env, f: JobFilter = {}): Promise<JobRow[]> {
  const where: string[] = [], args: unknown[] = [];
  if (f.status && f.status !== 'all') {
    if (f.status === 'active') where.push("status IN ('queued','applied','replied','interview','offer')");
    else if (isStatus(f.status)) { where.push('status=?'); args.push(f.status); }
  }
  if (f.minMatch) { where.push('match_pct>=?'); args.push(f.minMatch); }
  if (f.q) { where.push('(title LIKE ? OR company LIKE ?)'); const like = `%${f.q.replace(/[%_]/g, '')}%`; args.push(like, like); }
  const limit = Math.max(1, Math.min(200, f.limit ?? 60));
  const { results } = await env.DB.prepare(`SELECT * FROM jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY (status='new') DESC, match_pct DESC, first_seen DESC LIMIT ${limit}`).bind(...args).all<JobRow>();
  return results;
}

export async function jobCounts(env: Env): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status').all<{ status: string; n: number }>();
  const out: Record<string, number> = Object.fromEntries(STATUSES.map((x) => [x, 0]));
  for (const r of results) out[r.status] = r.n;
  return out;
}

export async function getJob(env: Env, id: number): Promise<JobRow | null> {
  return env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first<JobRow>();
}

/** Boss changes one job's status. "applied" stamps the date and sets the follow-up reminder 7 days ahead. */
export async function setStatus(env: Env, id: number, status: JobStatus, note?: string, now = Date.now()): Promise<JobRow | null> {
  const job = await getJob(env, id);
  if (!job) return null;
  const applied = status === 'applied' && job.status !== 'applied';
  const closed = status === 'rejected' || status === 'offer' || status === 'ignored';
  await env.DB.prepare('UPDATE jobs SET status=?, note=?, updated_at=?, applied_at=?, followup_at=? WHERE id=?').bind(
    status, note === undefined ? job.note : s(note, 300), now,
    applied ? now : job.applied_at,
    closed ? null : applied ? now + FOLLOWUP_DAYS * DAY : job.followup_at, id).run();
  return getJob(env, id);
}

/** Many jobs to one status at once (the "Sab applied" button). Only ids that exist change; returns how many. */
export async function setStatusMany(env: Env, ids: number[], status: JobStatus, now = Date.now()): Promise<number> {
  const clean = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
  if (!clean.length) return 0;
  const marks = clean.map(() => '?').join(',');
  const fu = status === 'applied' ? now + FOLLOWUP_DAYS * DAY : null;
  const r = await env.DB.prepare(`UPDATE jobs SET status=?, updated_at=?, applied_at=CASE WHEN ?='applied' AND applied_at IS NULL THEN ? ELSE applied_at END, followup_at=CASE WHEN ?='applied' THEN ? ELSE followup_at END WHERE id IN (${marks}) AND status NOT IN ('offer','rejected')`)
    .bind(status, now, status, now, status, fu, ...clean).run();
  return Number(r.meta.changes ?? 0);
}

/**
 * "Apply all": picks the best NEW jobs (match >= minMatch, at most `limit`) that have an apply link and puts them in the apply queue.
 * KIRA cannot log in to LinkedIn/Naukri for Boss, so the queue is what the dashboard opens tab by tab; "Sab applied" then marks them in one tap.
 */
export async function applyAll(env: Env, opts: { minMatch?: number; limit?: number } = {}, now = Date.now()): Promise<JobRow[]> {
  const minMatch = Math.max(0, Math.min(100, opts.minMatch ?? 60)), limit = Math.max(1, Math.min(50, opts.limit ?? 25));
  const { results } = await env.DB.prepare("SELECT id FROM jobs WHERE status='new' AND apply_link!='' AND match_pct>=? ORDER BY match_pct DESC, first_seen DESC LIMIT ?").bind(minMatch, limit).all<{ id: number }>();
  if (results.length) await setStatusMany(env, results.map((r) => r.id), 'queued', now);
  return listJobs(env, { status: 'queued', limit: 50 });
}

/** One line per job for Telegram. */
export function jobLine(j: { id: number; title: string; company: string; location: string; match_pct: number; status: string }, withStatus = false): string {
  return `#${j.id} ${j.title} | ${j.company}${j.location ? ' | ' + j.location : ''} | ${j.match_pct}%${withStatus ? ' | ' + j.status : ''}`;
}

export function trackerText(counts: Record<string, number>): string {
  const g = (k: string) => counts[k] ?? 0;
  return `Naye: ${g('new')} | Queue: ${g('queued')} | Applied: ${g('applied')} | Jawab aaya: ${g('replied')} | Interview: ${g('interview')} | Offer: ${g('offer')} | Reject: ${g('rejected')}`;
}

export const DEFAULT_ALERT_MIN = 60;
/** New jobs at or above this match % get a message. Boss changes it with "/jobs alert 70". */
export async function alertMin(env: Env): Promise<number> {
  const v = Number(await getSetting(env, 'jobs_alert_min'));
  return Number.isFinite(v) && v >= 1 && v <= 100 ? v : DEFAULT_ALERT_MIN;
}
