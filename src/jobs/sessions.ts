import type { Env } from '../types.ts';
import { decrypt, encrypt } from '../security/crypto.ts';
import { getSetting, setSetting } from '../db.ts';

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

// ---------------------------------------------------------------- v5.21: login from the dashboard (no terminal)
// Boss can paste the cookies of his OWN logged-in browser (Cookie-Editor export, a "name=value; name2=value2" header line, or a Playwright session file).
// Only cookies of that site's own domain are kept, the rest are dropped; the result is stored exactly like a login_once.py session (AES-GCM encrypted).
// The password is never typed or stored. LinkedIn is not in SESSION_SITES, so it can never be saved here.
const BASE: Record<string, string> = { naukri: 'naukri.com', internshala: 'internshala.com', foundit: 'foundit.in', shine: 'shine.com' };
const SAME_SITE: Record<string, 'Strict' | 'Lax' | 'None'> = { strict: 'Strict', lax: 'Lax', none: 'None', no_restriction: 'None' };
export interface PwCookie { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite: 'Strict' | 'Lax' | 'None' }

const okDomain = (site: string, domain: string): boolean => { const d = domain.replace(/^\./, '').toLowerCase(); return d === BASE[site] || d.endsWith('.' + BASE[site]); };

/** Any of the three paste formats -> Playwright cookies of this site only. Returns [] for junk. */
export function parseCookiePaste(site: string, input: unknown): PwCookie[] {
  if (!isSite(site)) return [];
  let data: unknown = input;
  if (typeof data === 'string') {
    const t = data.trim();
    if (t.startsWith('{') || t.startsWith('[')) { try { data = JSON.parse(t); } catch { return []; } }
    else { // a Cookie header line copied from the browser's network tab: name=value; name2=value2
      const out: PwCookie[] = [];
      for (const part of t.replace(/^cookie:\s*/i, '').split(/;\s*/)) {
        const i = part.indexOf('=');
        const name = part.slice(0, i).trim(), value = part.slice(i + 1).trim();
        if (i > 0 && /^[\w!#$%&'*+.^`|~-]+$/.test(name) && value && out.length < 200) out.push({ name, value: value.slice(0, 4000), domain: '.' + BASE[site], path: '/', expires: -1, httpOnly: false, secure: true, sameSite: 'Lax' });
      }
      return out;
    }
  }
  const list: any[] = Array.isArray(data) ? data : Array.isArray((data as any)?.cookies) ? (data as any).cookies : [];
  const out: PwCookie[] = [];
  for (const c of list.slice(0, 400)) {
    if (!c || typeof c !== 'object') continue;
    const name = String(c.name ?? '').trim(), value = String(c.value ?? ''), domain = String(c.domain ?? '').trim();
    if (!name || !value || !domain || !okDomain(site, domain)) continue;
    const exp = Number(c.expires ?? c.expirationDate ?? -1);
    out.push({
      name: name.slice(0, 200), value: value.slice(0, 4000), domain: (c.hostOnly === true ? domain.replace(/^\./, '') : domain).slice(0, 120), path: String(c.path ?? '/').slice(0, 200) || '/',
      expires: Number.isFinite(exp) && exp > 0 ? exp : -1, httpOnly: c.httpOnly === true, secure: c.secure !== false, sameSite: SAME_SITE[String(c.sameSite ?? '').toLowerCase()] ?? 'Lax',
    });
    if (out.length >= 200) break;
  }
  return out;
}

/** Saves pasted cookies as the site's login. Returns how many cookies were kept, or a reason. */
export async function saveCookiePaste(env: Env, site: string, input: unknown, now = Date.now()): Promise<{ ok: true; kept: number } | { ok: false; error: string }> {
  if (!env.TOKEN_ENC_KEY) return { ok: false, error: 'Worker mein TOKEN_ENC_KEY secret set karo: login uske bina store nahi hota.' };
  if (!isSite(site)) return { ok: false, error: 'Ye site login ke liye supported nahi hai (LinkedIn jaan-bujhkar nahi).' };
  const cookies = parseCookiePaste(site, input);
  if (cookies.length < 2) return { ok: false, error: `${SESSION_SITES[site].label} ke cookies nahi mile. ${SESSION_SITES[site].label} mein login karke Cookie-Editor se "Export > JSON" copy karo aur yahan paste karo (sirf ${BASE[site]} ke cookies chalte hain).` };
  const r = await saveSession(env, site, JSON.stringify({ cookies, origins: [] }), now);
  if (r !== 'ok') return { ok: false, error: r === 'no-key' ? 'TOKEN_ENC_KEY secret set nahi hai.' : 'Cookies bahut bade ya galat hain.' };
  await setSetting(env, `jobs_sess_src_${site}`, 'paste');
  await setSetting(env, `jobs_sess_ok_${site}`, '');
  return { ok: true, kept: cookies.length };
}

export interface SessionDetail { site: string; label: string; connected: boolean; saved_at: number; source: string; cookies: number; expires_at: number; verified_at: number }
/** One row per login site for the dashboard: saved or not, how old, when its cookies run out (the site may still log out earlier), and when the pipeline last used it successfully. */
export async function sessionDetails(env: Env, now = Date.now()): Promise<SessionDetail[]> {
  const saved = new Map((await listSessions(env)).map((x) => [x.site, x.saved_at]));
  const out: SessionDetail[] = [];
  for (const site of Object.keys(SESSION_SITES)) {
    const at = saved.get(site) ?? 0;
    let cookies = 0, expires = 0;
    if (at) {
      try {
        const st = JSON.parse((await loadSession(env, site)) ?? 'null');
        const list: { expires?: number }[] = Array.isArray(st?.cookies) ? st.cookies : [];
        cookies = list.length;
        const exp = list.map((c) => Number(c.expires)).filter((e) => Number.isFinite(e) && e * 1000 > now);
        expires = exp.length ? Math.max(...exp) * 1000 : 0;
      } catch { /* unreadable: still shown as saved */ }
    }
    out.push({ site, label: SESSION_SITES[site].label, connected: !!at, saved_at: at, source: at ? ((await getSetting(env, `jobs_sess_src_${site}`)) || 'script') : '', cookies, expires_at: expires, verified_at: Number(await getSetting(env, `jobs_sess_ok_${site}`)) || 0 });
  }
  return out;
}
export async function markVerified(env: Env, site: string, now = Date.now()): Promise<void> { if (isSite(site)) await setSetting(env, `jobs_sess_ok_${site}`, String(now)); }
