import type { Env } from '../types.ts';
import { SKILLS_CATALOG, SKILL_ALIASES } from './skills.ts';

// v5.16.1 Jobs: the candidate profile (read from the resume, completed by Boss in the app) and the questions KIRA still has.
export const WORK_MODES = ['onsite', 'hybrid', 'remote', 'any'] as const;

export interface Profile {
  name: string; headline: string; email: string; phone: string;
  roles: string[]; locations: string[]; skills: string[]; experience_years: number | null;
  education: string; summary: string;
  // answers application forms keep asking for
  current_ctc: string; expected_ctc: string; notice_period: string; work_mode: string;
  linkedin: string; github: string; portfolio: string;
}
export type ProfileKey = keyof Profile;

export const EMPTY: Profile = {
  name: '', headline: '', email: '', phone: '', roles: [], locations: [], skills: [], experience_years: null, education: '', summary: '',
  current_ctc: '', expected_ctc: '', notice_period: '', work_mode: '', linkedin: '', github: '', portfolio: '',
};
const LIST_KEYS: ProfileKey[] = ['roles', 'locations', 'skills'];
const TEXT_LIMIT: Partial<Record<ProfileKey, number>> = { name: 80, headline: 120, email: 120, phone: 30, education: 200, summary: 500, current_ctc: 40, expected_ctc: 40, notice_period: 40, work_mode: 10, linkedin: 200, github: 200, portfolio: 200 };

const str = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v: unknown, n: number, max: number): string[] => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n;]/) : [];
  const seen = new Set<string>(), out: string[] = [];
  for (const x of raw) { const t = str(x, max); const k = t.toLowerCase(); if (t && !seen.has(k)) { seen.add(k); out.push(t); } if (out.length >= n) break; }
  return out;
};

/** Takes any object (AI output, form post) and returns only known keys with safe values. Keys that are absent stay absent (partial update). */
export function cleanProfile(raw: any): Partial<Profile> {
  const out: Partial<Profile> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(EMPTY) as ProfileKey[]) {
    if (!(k in raw)) continue;
    const v = raw[k];
    if (LIST_KEYS.includes(k)) (out as any)[k] = list(v, k === 'skills' ? 40 : 8, 50);
    else if (k === 'experience_years') { const n = v === '' || v == null ? null : Number(v); out.experience_years = n !== null && Number.isFinite(n) && n >= 0 && n <= 60 ? Math.round(n * 10) / 10 : null; }
    else if (k === 'work_mode') { const m = str(v, 10).toLowerCase(); out.work_mode = (WORK_MODES as readonly string[]).includes(m) ? m : ''; }
    else if (k === 'email') { const e = str(v, 120); out.email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''; }
    else (out as any)[k] = str(v, TEXT_LIMIT[k] ?? 100);
  }
  return out;
}

export interface Question { key: ProfileKey; label: string; hint: string; required: boolean; kind: 'text' | 'number' | 'choice' | 'list'; options?: readonly string[] }
const empty = (p: Profile, k: ProfileKey): boolean => { const v = p[k]; return Array.isArray(v) ? v.length === 0 : v === null || v === ''; };

/** What KIRA still needs. `required` ones block the job search; the rest only make applying faster. */
export function missingQuestions(p: Profile): Question[] {
  const all: Question[] = [
    { key: 'roles', label: 'Kaunse roles dhoondhne hain?', hint: 'Comma se alag: Backend Engineer, .NET Developer', required: true, kind: 'list' },
    { key: 'locations', label: 'Kaunse shehar? (Remote bhi likh sakte ho)', hint: 'Noida, Gurugram, Remote', required: true, kind: 'list' },
    { key: 'skills', label: 'Aapki main skills', hint: 'C#, SQL, Azure ...', required: true, kind: 'list' },
    { key: 'experience_years', label: 'Kitne saal ka experience?', hint: 'Jaise 3 ya 2.5', required: true, kind: 'number' },
    { key: 'work_mode', label: 'Kaisa kaam chahiye?', hint: '', required: false, kind: 'choice', options: WORK_MODES },
    { key: 'expected_ctc', label: 'Expected salary', hint: 'Jaise 18 LPA', required: false, kind: 'text' },
    { key: 'current_ctc', label: 'Abhi ki salary', hint: 'Jaise 12 LPA', required: false, kind: 'text' },
    { key: 'notice_period', label: 'Notice period', hint: 'Jaise Immediate ya 30 days', required: false, kind: 'text' },
    { key: 'email', label: 'Email (applications ke liye)', hint: '', required: false, kind: 'text' },
    { key: 'phone', label: 'Phone', hint: '', required: false, kind: 'text' },
    { key: 'linkedin', label: 'LinkedIn link', hint: 'https://linkedin.com/in/...', required: false, kind: 'text' },
  ];
  return all.filter((q) => empty(p, q.key));
}
export const isReady = (p: Profile): boolean => missingQuestions(p).every((q) => !q.required);

/** The text file the job finder reads (jobs/input/search_profile.txt). */
export function toSearchProfile(p: Profile): string {
  const lines = ['# Written by KIRA from your resume + the answers you gave in the app.', `roles: ${p.roles.join(', ')}`, `locations: ${p.locations.join(', ')}`, `skills: ${p.skills.join(', ')}`];
  lines.push(`experience_years: ${p.experience_years ?? ''}`);
  return lines.join('\n') + '\n';
}

export function profileSummary(p: Profile): string {
  const bits = [p.name, p.headline, p.experience_years != null ? `${p.experience_years} saal` : '', p.roles.length ? `Roles: ${p.roles.join(', ')}` : '', p.locations.length ? `Shehar: ${p.locations.join(', ')}` : '', p.skills.length ? `Skills: ${p.skills.slice(0, 12).join(', ')}${p.skills.length > 12 ? '...' : ''}` : ''];
  return bits.filter(Boolean).join('\n');
}

// ---------------------------------------------------------------- reading the resume text WITHOUT AI (used when no AI answers, and to top up the AI's skills)
export function detectSkills(text: string): string[] {
  const low = text.toLowerCase(), found: string[] = [];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const skill of SKILLS_CATALOG) {
    // \b does not work next to + # . so use "not a letter/digit" on both sides
    if (new RegExp(`(?<![a-z0-9])${esc(skill.toLowerCase())}(?![a-z0-9])`).test(low)) found.push(skill);
  }
  for (const [alias, label] of Object.entries(SKILL_ALIASES)) if (low.includes(alias) && !found.includes(label)) found.push(label);
  return found;
}

export function estimateYears(text: string, now = new Date()): number | null {
  const explicit = [...text.matchAll(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:professional\s+)?experience/gi)].map((m) => Number(m[1])).filter((n) => n > 0 && n <= 50);
  if (explicit.length) return Math.max(...explicit);
  // else: span from the earliest to the latest year in "2019 - 2022" / "Jan 2021 - Present" ranges
  let lo = 9999, hi = 0, any = false;
  for (const m of text.matchAll(/((?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:19|20)\d{2}|present|current|till date|now)/gi)) {
    const a = Number(m[1]), b = /^\d/.test(m[2]) ? Number(m[2]) : now.getFullYear() + now.getMonth() / 12;
    if (b >= a && a > 1990) { lo = Math.min(lo, a); hi = Math.max(hi, b); any = true; }
  }
  return any && hi > lo ? Math.round((hi - lo) * 10) / 10 : null;
}

/** Offline guess from the text alone: email, phone, links, skills, years. Roles/locations are left for the AI or for Boss. */
export function guessProfile(text: string): Partial<Profile> {
  const out: Partial<Profile> = { skills: detectSkills(text) };
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(text)?.[0];
  if (email) out.email = email;
  const phone = /(?:\+?\d{1,3}[\s-]?)?(?:\d[\s-]?){10}/.exec(text)?.[0]?.trim();
  if (phone) out.phone = phone.replace(/\s+/g, ' ');
  const li = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i.exec(text)?.[0];
  if (li) out.linkedin = /^https?:/i.test(li) ? li : `https://${li}`;
  const gh = /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+/i.exec(text)?.[0];
  if (gh) out.github = /^https?:/i.test(gh) ? gh : `https://${gh}`;
  const years = estimateYears(text);
  if (years !== null) out.experience_years = years;
  const first = text.split('\n').map((l) => l.trim()).find((l) => l && l.length < 60 && !/[@\d]/.test(l));
  if (first) out.name = first;
  return out;
}

// ---------------------------------------------------------------- storage
export interface StoredProfile { profile: Profile; edited: ProfileKey[]; resume_text: string; resume_name: string; updated_at: number }

export async function loadProfile(env: Env): Promise<StoredProfile> {
  const row = await env.DB.prepare('SELECT * FROM job_profile WHERE id=1').first<{ data: string; edited: string; resume_text: string; resume_name: string; updated_at: number }>();
  let data: any = {}, edited: any = [];
  try { data = JSON.parse(row?.data ?? '{}'); edited = JSON.parse(row?.edited ?? '[]'); } catch { /* corrupt row: start empty */ }
  return {
    profile: { ...EMPTY, ...cleanProfile(data) }, edited: (Array.isArray(edited) ? edited : []).filter((k: string) => Object.hasOwn(EMPTY, k)) as ProfileKey[],
    resume_text: row?.resume_text ?? '', resume_name: row?.resume_name ?? '', updated_at: row?.updated_at ?? 0,
  };
}

async function write(env: Env, s: StoredProfile, now: number): Promise<void> {
  await env.DB.prepare('INSERT OR REPLACE INTO job_profile(id,data,edited,resume_text,resume_name,updated_at) VALUES(1,?,?,?,?,?)')
    .bind(JSON.stringify(s.profile), JSON.stringify(s.edited), s.resume_text, s.resume_name, now).run();
}

/** Boss typed these in the app: they win, and a later resume upload will not overwrite them. */
export async function saveEdits(env: Env, patch: unknown, now = Date.now()): Promise<StoredProfile> {
  const cur = await loadProfile(env);
  const clean = cleanProfile(patch);
  const edited = new Set(cur.edited);
  for (const k of Object.keys(clean) as ProfileKey[]) edited.add(k);
  const next = { ...cur, profile: { ...cur.profile, ...clean }, edited: [...edited] };
  await write(env, next, now);
  return next;
}

/** A new resume: store its text and fill every field Boss has not edited himself. Empty extracted values never erase an existing value. */
export async function applyResume(env: Env, resume: { name: string; text: string }, extracted: Partial<Profile>, now = Date.now()): Promise<StoredProfile> {
  const cur = await loadProfile(env);
  const merged: Profile = { ...cur.profile };
  for (const [k, v] of Object.entries(cleanProfile(extracted)) as [ProfileKey, any][]) {
    if (cur.edited.includes(k)) continue;
    const blank = Array.isArray(v) ? v.length === 0 : v === null || v === '';
    if (!blank) (merged as any)[k] = v;
  }
  const next: StoredProfile = { ...cur, profile: merged, resume_text: resume.text.slice(0, 30_000), resume_name: str(resume.name, 120) };
  await write(env, next, now);
  return next;
}

export async function clearProfile(env: Env): Promise<void> { await env.DB.prepare('DELETE FROM job_profile WHERE id=1').run(); }
export async function clearResumeText(env: Env, now = Date.now()): Promise<void> { const c = await loadProfile(env); await write(env, { ...c, resume_text: '', resume_name: '' }, now); }

export interface ProfileView { profile: Profile; ready: boolean; questions: Question[]; edited: ProfileKey[]; resume: { name: string; chars: number; updated_at: number } | null }
export async function profileView(env: Env): Promise<ProfileView> {
  const s = await loadProfile(env);
  return { profile: s.profile, ready: isReady(s.profile), questions: missingQuestions(s.profile), edited: s.edited, resume: s.resume_text ? { name: s.resume_name, chars: s.resume_text.length, updated_at: s.updated_at } : null };
}
