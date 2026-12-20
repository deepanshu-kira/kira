// v5.21 Jobs: which job site needs a login, and what KIRA can do on it. One table, used by the dashboard (Login card, job rows), the auto apply gate and the Telegram status.
// 'form'    company application forms (Greenhouse, Lever): no login, the pipeline fills them.
// 'session' sites where Boss logs in ONCE (login_once.py or pasted cookies in the dashboard); then one-click "Apply" jobs are applied automatically.
// 'manual'  sites that need a login or captcha but where automation is not built: Boss applies by hand (the dashboard opens the link).
// 'blocked' LinkedIn: automation gets accounts restricted, so it is never automated.
export type ApplyMode = 'form' | 'session' | 'manual' | 'blocked';
export interface Platform { key: string; label: string; hosts: string[]; mode: ApplyMode; login: boolean; loginUrl: string; note: string }

export const PLATFORMS: Platform[] = [
  { key: 'greenhouse', label: 'Greenhouse (company forms)', hosts: ['boards.greenhouse.io', 'job-boards.greenhouse.io'], mode: 'form', login: false, loginUrl: '', note: 'Login nahi chahiye. KIRA form khud bharti hai; captcha ya extra sawal aaye to aapko batati hai.' },
  { key: 'lever', label: 'Lever (company forms)', hosts: ['jobs.lever.co'], mode: 'form', login: false, loginUrl: '', note: 'Login nahi chahiye. KIRA form khud bharti hai; captcha ya extra sawal aaye to aapko batati hai.' },
  { key: 'naukri', label: 'Naukri', hosts: ['naukri.com', 'www.naukri.com'], mode: 'session', login: true, loginUrl: 'https://www.naukri.com/nlogin/login', note: 'Ek baar login connect karo; phir ek-click "Apply" wale jobs auto apply hote hain. Questionnaire wale jobs aapke liye queue mein aate hain.' },
  { key: 'internshala', label: 'Internshala', hosts: ['internshala.com', 'www.internshala.com'], mode: 'session', login: true, loginUrl: 'https://internshala.com/login/user', note: 'Ek baar login connect karo; cover letter/extra sawal wale internships aapke liye queue mein aate hain.' },
  { key: 'foundit', label: 'Foundit', hosts: ['foundit.in', 'www.foundit.in'], mode: 'session', login: true, loginUrl: 'https://www.foundit.in/rio/login', note: 'Ek baar login connect karo; ek-click Apply wale jobs auto apply hote hain.' },
  { key: 'shine', label: 'Shine', hosts: ['shine.com', 'www.shine.com'], mode: 'session', login: true, loginUrl: 'https://www.shine.com/login/', note: 'Ek baar login connect karo; ek-click Apply wale jobs auto apply hote hain.' },
  { key: 'linkedin', label: 'LinkedIn', hosts: ['linkedin.com', 'www.linkedin.com', 'in.linkedin.com'], mode: 'blocked', login: true, loginUrl: 'https://www.linkedin.com/login', note: 'Automation se LinkedIn account restrict ho sakta hai, isliye yahan KIRA kabhi apply nahi karti. Link khulta hai, aap khud Easy Apply dabao.' },
  { key: 'indeed', label: 'Indeed', hosts: ['indeed.com', 'in.indeed.com', 'www.indeed.com'], mode: 'manual', login: true, loginUrl: 'https://secure.indeed.com/auth', note: 'Captcha aur login ki wajah se khud apply karna hota hai. Browser mein apna Indeed login rakho, link seedha khulega.' },
  { key: 'glassdoor', label: 'Glassdoor', hosts: ['glassdoor.com', 'www.glassdoor.co.in', 'www.glassdoor.com'], mode: 'manual', login: true, loginUrl: 'https://www.glassdoor.co.in/profile/login_input.htm', note: 'Aksar company ki site par bhejta hai. Khud apply karo.' },
  { key: 'instahyre', label: 'Instahyre', hosts: ['instahyre.com', 'www.instahyre.com'], mode: 'manual', login: true, loginUrl: 'https://www.instahyre.com/login/', note: 'Profile se "interested" dabana hota hai. Browser mein login rakho, khud dabao.' },
  { key: 'cutshort', label: 'Cutshort', hosts: ['cutshort.io', 'www.cutshort.io'], mode: 'manual', login: true, loginUrl: 'https://cutshort.io/login', note: 'Browser mein login rakho, khud apply karo.' },
  { key: 'wellfound', label: 'Wellfound', hosts: ['wellfound.com', 'www.wellfound.com', 'angel.co'], mode: 'manual', login: true, loginUrl: 'https://wellfound.com/login', note: 'Har job ke saath chhota note likhna hota hai. Khud apply karo.' },
  { key: 'unstop', label: 'Unstop', hosts: ['unstop.com', 'www.unstop.com'], mode: 'manual', login: true, loginUrl: 'https://unstop.com/auth/login', note: 'Browser mein login rakho, khud apply karo.' },
  { key: 'apna', label: 'Apna', hosts: ['apna.co', 'www.apna.co'], mode: 'manual', login: true, loginUrl: 'https://apna.co/', note: 'Phone OTP login hai. Khud apply karo.' },
  { key: 'workindia', label: 'WorkIndia', hosts: ['workindia.in', 'www.workindia.in'], mode: 'manual', login: true, loginUrl: 'https://www.workindia.in/', note: 'Phone OTP login hai. Khud apply karo.' },
  { key: 'hirect', label: 'Hirect', hosts: ['hirect.in', 'www.hirect.in'], mode: 'manual', login: true, loginUrl: 'https://www.hirect.in/', note: 'App par chat se hota hai. Khud apply karo.' },
  { key: 'freshersworld', label: 'Freshersworld', hosts: ['freshersworld.com', 'www.freshersworld.com'], mode: 'manual', login: true, loginUrl: 'https://www.freshersworld.com/user/login', note: 'Browser mein login rakho, khud apply karo.' },
];
export const PLATFORM_KEYS = PLATFORMS.map((p) => p.key);
const byKey = new Map(PLATFORMS.map((p) => [p.key, p]));
export const platformByKey = (k: string): Platform | null => byKey.get(k) ?? null;

/** The platform of a job link (https only, exact host or its subdomain). Falls back to the job's source label ("Naukri", "LinkedIn" ...). */
export function platformOf(link: string, source = ''): Platform | null {
  try {
    const u = new URL(link);
    if (u.protocol === 'https:') {
      const h = u.hostname.toLowerCase();
      const hit = PLATFORMS.find((p) => p.hosts.some((x) => h === x || h.endsWith('.' + x)));
      if (hit) return hit;
    }
  } catch { /* no link or not a URL: try the source label */ }
  const s = source.toLowerCase();
  return s ? PLATFORMS.find((p) => s.includes(p.key)) ?? null : null;
}

export type RouteMode = 'auto' | 'login-needed' | 'manual' | 'blocked' | 'off' | 'none';
export interface ApplyRoute { mode: RouteMode; platform: string; label: string; hint: string }

/** What will happen to ONE job: applied automatically, needs a login first, or Boss applies by hand. `connected` = sites with a saved login, `off` = platform keys Boss switched off for auto apply. */
export function applyRoute(link: string, source: string, connected: string[], off: string[]): ApplyRoute {
  const p = platformOf(link, source);
  if (!link) return { mode: 'none', platform: p?.key ?? '', label: 'Link nahi hai', hint: 'Is job ka apply link nahi mila. Company ki site par dhoondho.' };
  if (!p) return { mode: 'manual', platform: '', label: 'Khud apply karo', hint: 'Company ki apni site hai; form khud bharna hoga.' };
  if (p.mode === 'blocked') return { mode: 'blocked', platform: p.key, label: `${p.label}: khud apply`, hint: p.note };
  if (off.includes(p.key) && (p.mode === 'form' || p.mode === 'session')) return { mode: 'off', platform: p.key, label: `${p.label}: auto apply band`, hint: 'Aapne is site par auto apply band rakha hai. Khud apply karo ya dashboard mein wapas chalu karo.' };
  if (p.mode === 'form') return { mode: 'auto', platform: p.key, label: 'Auto apply ho sakta hai', hint: p.note };
  if (p.mode === 'session') return connected.includes(p.key)
    ? { mode: 'auto', platform: p.key, label: `Auto apply (${p.label} login connected)`, hint: p.note }
    : { mode: 'login-needed', platform: p.key, label: `${p.label} login connect karo`, hint: `Dashboard > Jobs > Login mein ${p.label} connect karo, tab ye job auto apply hoga. Tab tak khud apply karo.` };
  return { mode: 'manual', platform: p.key, label: `${p.label}: khud apply`, hint: p.note };
}

// ---- Boss's own auto apply rules (settings): sites off, companies never to apply to, title words to skip.
export interface AutoRules { off: string[]; block: string[]; words: string[] }
export const cleanList = (v: unknown, n: number, max: number, minLen = 1): string[] => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n;]/) : [];
  const seen = new Set<string>(), out: string[] = [];
  for (const x of raw) {
    const t = String(x ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).toLowerCase();
    if (t.length >= minLen && !seen.has(t)) { seen.add(t); out.push(t); }
    if (out.length >= n) break;
  }
  return out;
};
export const cleanOff = (v: unknown): string[] => cleanList(v, 20, 20).filter((k) => byKey.get(k)?.mode === 'form' || byKey.get(k)?.mode === 'session');

/** Why auto apply must NOT touch this job (null = fine). Plain code: company/title text is data, it can only match Boss's words. */
export function autoSkipReason(job: { title: string; company: string; apply_link: string; source?: string }, rules: AutoRules): string | null {
  const p = platformOf(job.apply_link, job.source ?? '');
  if (p && rules.off.includes(p.key)) return `${p.label} par auto apply band hai`;
  const company = job.company.toLowerCase(), title = job.title.toLowerCase();
  const c = rules.block.find((b) => company.includes(b));
  if (c) return `company "${c}" aapki block list mein hai`;
  const w = rules.words.find((x) => (x.length <= 3 ? new RegExp(`(^|[^a-z0-9])${x.replace(/[^a-z0-9]/g, '')}([^a-z0-9]|$)`).test(title) : title.includes(x)));
  if (w) return `title mein "${w}" hai (skip words)`;
  return null;
}
