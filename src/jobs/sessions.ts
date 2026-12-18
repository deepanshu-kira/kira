import type { Env } from '../types.ts';
import { decrypt, encrypt } from '../security/crypto.ts';

// Login sessions for job sites that need a login (Naukri, Internshala ...). Boss logs in ONCE on his own computer (jobs/login_once.py: a real browser
// window, so OTP / captcha are his to solve); the browser's saved session (cookies, never the password) is stored here AES-GCM encrypted with
// TOKEN_ENC_KEY, and the job finder reuses it to apply. Without TOKEN_ENC_KEY nothing is stored. LinkedIn is deliberately not supported:
// it restricts accounts that use automation.
export const SESSION_SITES: Record<string, { label: string; hosts: string[]; login: string }> = {
  naukri: { label: 'Naukri', hosts: ['naukri.com', 'www.naukri.com'], login: 'https://www.naukri.com/nlogin/login' },
  internshala: { label: 'Internshala', hosts: ['internshala.com', 'www.internshala.com'], login: 'https://internshala.com/login/user' },
  foundit: { label: 'Foundit', hosts: ['foundit.in', 'www.foundit.in'], login: 'https://www.foundit.in/rio/login' },
  shine: { label: 'Shine', hosts: ['shine.com', 'www.shine.com'], login: 'https://www.shine.com/login/' },
};
export const MAX_SESSION = 400_000;

const ensure = (env: Env) => env.DB.prepare('CREATE TABLE IF NOT EXISTS job_sessions (site TEXT PRIMARY KEY, blob TEXT NOT NULL, saved_at INTEGER NOT NULL)').run();
export const isSite = (s: unknown): s is string => typeof s === 'string' && Object.hasOwn(SESSION_SITES, s);

/** Which site (if any) a job link belongs to. */
export function siteOf(link: string): string | null {
  try { const u = new URL(link); if (u.protocol !== 'https:') return null; return Object.keys(SESSION_SITES).find((k) => SESSION_SITES[k].hosts.includes(u.hostname)) ?? null; } catch { return null; }
}

export async function saveSession(env: Env, site: string, stateJson: string, now = Date.now()): Promise<'ok' | 'no-key' | 'bad'> {
  if (!env.TOKEN_ENC_KEY) return 'no-key';
  if (!isSite(site) || stateJson.length > MAX_SESSION) return 'bad';
  try { const s = JSON.parse(stateJson); if (!Array.isArray(s?.cookies) || !s.cookies.length) return 'bad'; } catch { return 'bad'; }
  await ensure(env);
  await env.DB.prepare('INSERT INTO job_sessions(site,blob,saved_at) VALUES(?,?,?) ON CONFLICT(site) DO UPDATE SET blob=excluded.blob, saved_at=excluded.saved_at')
    .bind(site, await encrypt(env.TOKEN_ENC_KEY, stateJson), now).run();
  return 'ok';
}

export async function loadSession(env: Env, site: string): Promise<string | null> {
  if (!env.TOKEN_ENC_KEY || !isSite(site)) return null;
  await ensure(env);
  const r = await env.DB.prepare('SELECT blob FROM job_sessions WHERE site=?').bind(site).first<{ blob: string }>();
  if (!r) return null;
  try { return await decrypt(env.TOKEN_ENC_KEY, r.blob); } catch { return null; }
}

export async function dropSession(env: Env, site: string): Promise<void> {
  await ensure(env);
  await env.DB.prepare('DELETE FROM job_sessions WHERE site=?').bind(site).run();
}

export async function listSessions(env: Env): Promise<{ site: string; label: string; saved_at: number }[]> {
  await ensure(env);
  const { results } = await env.DB.prepare('SELECT site,saved_at FROM job_sessions ORDER BY site').all<{ site: string; saved_at: number }>();
  return results.filter((r) => isSite(r.site)).map((r) => ({ ...r, label: SESSION_SITES[r.site].label }));
}
