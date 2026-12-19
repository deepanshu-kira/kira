import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';
import { decrypt, encrypt } from '../security/crypto.ts';
import { randomId, safeEqual } from '../security/auth.ts';
import { alertBoss } from '../alert.ts';

// v5.17 Instagram. Official Meta API only: "Instagram API with Instagram Login" (Business Login for Instagram, host graph.instagram.com).
// No Facebook Page is needed. KIRA NEVER sees or stores the Instagram password: Boss logs in on Instagram's own page (or pastes a token he made in the
// Meta App Dashboard > Instagram > API setup > Generate token) and only the access token is kept, AES-GCM encrypted with TOKEN_ENC_KEY.
// Password logins / cookie bots break Instagram's rules and get accounts restricted, so they are deliberately not supported.
// Needs an Instagram Business or Creator account. Works for Boss's own account while the Meta app is in Development mode (no App Review).

export class IgNotConnected extends Error {}
/** A Graph API error: message already shortened and (for known codes) turned into plain Hinglish. */
export class IgError extends Error {
  status: number; code: number | null; sub: number | null; // plain fields (no constructor parameter properties: the test runner only strips types)
  constructor(message: string, status: number, code: number | null = null, sub: number | null = null) { super(message); this.status = status; this.code = code; this.sub = sub; }
}

const DEFAULT_VERSION = 'v27.0';
export const IG_SCOPES = 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_insights';
export const igVersion = (env: Env): string => (/^v\d{2}\.\d$/.test(env.IG_GRAPH_VERSION ?? '') ? env.IG_GRAPH_VERSION! : DEFAULT_VERSION);
/** 'ig' = token from "Instagram Login" (graph.instagram.com). 'fb' = token from "Unified Login" / Facebook Login for Business, which starts with EAA (graph.facebook.com). */
export type IgHost = 'ig' | 'fb';
export const igBase = (env: Env, host: IgHost = 'ig'): string => `https://${host === 'fb' ? 'graph.facebook.com' : 'graph.instagram.com'}/${igVersion(env)}`;
export const igRedirect = (env: Env): string => env.PUBLIC_URL.replace(/\/$/, '') + '/oauth/instagram/callback';
/** The "Instagram se login" button needs these (META_APP_ID / META_APP_SECRET = the Instagram app id and secret shown under Instagram > API setup). Pasting a token only needs TOKEN_ENC_KEY. */
export const igOauthReady = (env: Env): boolean => !!(env.TOKEN_ENC_KEY && env.META_APP_ID && env.META_APP_SECRET);

const RATE_CODES = new Set([4, 17, 32, 613, 80002, 80006]);

function graphError(status: number, body: any): IgError {
  const e = body?.error ?? {};
  const code = typeof e.code === 'number' ? e.code : null;
  const sub = typeof e.error_subcode === 'number' ? e.error_subcode : null;
  if (code !== null && RATE_CODES.has(code)) return new IgError('Instagram ne abhi limit laga di hai. Thodi der baad (kuch minute se ek ghante mein) dobara try karo.', status, code, sub);
  if (code === 10 || code === 200 || code === 283) return new IgError('Instagram ne ye permission nahi di. Meta App Dashboard mein is app ke permissions check karo aur Instagram dobara jodo.', status, code, sub);
  const raw = String(e.error_user_msg || e.message || `instagram api ${status}`).replace(/\s+/g, ' ').slice(0, 220);
  return new IgError(raw, status, code, sub);
}

// ---------------------------------------------------------------- login

/** One-time login link. The state is single use and expires in 10 minutes. */
export async function startConnect(env: Env): Promise<string> {
  if (!igOauthReady(env)) throw new Error('Instagram secrets missing (META_APP_ID, META_APP_SECRET, TOKEN_ENC_KEY)');
  const state = randomId(24);
  await setSetting(env, 'ig_state', `${state}:${Date.now() + 10 * 60_000}`);
  const u = new URL('https://www.instagram.com/oauth/authorize');
  u.searchParams.set('client_id', env.META_APP_ID!);
  u.searchParams.set('redirect_uri', igRedirect(env));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', IG_SCOPES);
  u.searchParams.set('state', state);
  return u.toString();
}

/** The OAuth callback. Returns false for a wrong / expired / already used state. Code -> short token -> 60 day token, then only that is kept (encrypted). */
export async function finishConnect(env: Env, code: string, state: string): Promise<boolean> {
  if (!igOauthReady(env)) throw new Error('Instagram secrets missing');
  const saved = await getSetting(env, 'ig_state');
  await setSetting(env, 'ig_state', ''); // single use, even on failure
  const [s, exp] = (saved ?? '').split(':');
  if (!s || !(await safeEqual(s, state)) || Number(exp) < Date.now()) return false;
  // Instagram sometimes appends "#_" to the code
  const clean = code.replace(/#_$/, '');
  const res = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ client_id: env.META_APP_ID!, client_secret: env.META_APP_SECRET!, grant_type: 'authorization_code', redirect_uri: igRedirect(env), code: clean }),
  });
  const raw = (await res.json().catch(() => ({}))) as any;
  const short = (raw?.data?.[0] ?? raw) as { access_token?: string; user_id?: number | string };
  if (!res.ok || !short?.access_token) throw new IgError(String(raw?.error_message || raw?.error?.message || `instagram login ${res.status}`).slice(0, 200), res.status);
  let token = String(short.access_token), expiresIn = 0;
  try {
    const q = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: env.META_APP_SECRET!, access_token: token });
    const r2 = await fetch(`https://graph.instagram.com/access_token?${q}`, { signal: AbortSignal.timeout(20000) });
    const d2 = (await r2.json().catch(() => ({}))) as any;
    if (r2.ok && d2?.access_token) { token = String(d2.access_token); expiresIn = Number(d2.expires_in) || 0; } // else the 1 hour token is kept; it will show as expired soon
  } catch { /* keep the short token */ }
  await saveToken(env, token, expiresIn);
  return true;
}

async function rawGet(env: Env, token: string, path: string, params: Record<string, string> = {}, host: IgHost = 'ig'): Promise<any> {
  const q = new URLSearchParams({ ...params, access_token: token });
  const res = await fetch(`${igBase(env, host)}/${path}?${q}`, { signal: AbortSignal.timeout(20000) });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || data?.error) throw graphError(res.status, data);
  return data;
}

/** The account a token belongs to. Meta answers with either {data:[{user_id,username}]} or the fields directly. */
async function whoAmI(env: Env, token: string): Promise<{ id: string; username: string }> {
  const d = await rawGet(env, token, 'me', { fields: 'user_id,username,account_type' });
  const r = (d?.data?.[0] ?? d) as { user_id?: string | number; id?: string | number; username?: string };
  const id = String(r.user_id ?? r.id ?? '');
  if (!/^\d{5,25}$/.test(id)) throw new IgError('Is login se koi Instagram professional (Business/Creator) account nahi mila. Instagram app mein account ko Professional banao aur dobara jodo.', 400);
  return { id, username: String(r.username ?? '').slice(0, 40) };
}

/**
 * Unified Login / Facebook Login token (starts with EAA, host graph.facebook.com). Such a token has no "/me" for the Instagram account, so the
 * Instagram account id is needed: pasted by Boss (Meta > API setup > the number under the account name) or, for a Page-linked token, found from /me/accounts.
 */
async function whoAmIFb(env: Env, token: string, hint: string): Promise<{ id: string; username: string }> {
  let id = /^\d{5,25}$/.test(hint) ? hint : '';
  if (!id) {
    try {
      const d = await rawGet(env, token, 'me/accounts', { fields: 'instagram_business_account{id}', limit: '25' }, 'fb');
      const ids = ((d?.data ?? []) as any[]).map((p) => String(p?.instagram_business_account?.id ?? '')).filter((x) => /^\d{5,25}$/.test(x));
      if (ids.length === 1) id = ids[0];
    } catch (e) { if (e instanceof IgError && e.code === 190) throw e; /* no Page linked: fall through to the id message */ }
  }
  if (!id) throw new IgError('Ye token Facebook-style hai, isliye Instagram account ID bhi chahiye. Meta > API setup with Unified login > step 2 mein account ke naam ke neeche wala lamba number copy karke "Instagram account ID" box mein daalo.', 400);
  const d = await rawGet(env, token, id, { fields: 'id,username' }, 'fb');
  if (!d?.username) throw new IgError('Is account ID par Instagram professional account nahi mila. ID aur token ek hi account ke hone chahiye.', 400);
  return { id: String(d.id ?? id), username: String(d.username).slice(0, 40) };
}

/**
 * Checks a token with Meta, finds the Instagram account it belongs to and keeps it (encrypted). Used by the login callback and by "token paste karo".
 * expiresInSec = 0 means "not known" (a pasted token): the daily refresh then finds out.
 * Both token kinds work: Instagram Login (graph.instagram.com) and Unified Login (graph.facebook.com, token starts with EAA, needs igAccountId).
 */
export async function saveToken(env: Env, token: string, expiresInSec = 0, igAccountId = ''): Promise<{ id: string; username: string }> {
  if (!env.TOKEN_ENC_KEY) throw new Error('TOKEN_ENC_KEY secret missing');
  token = token.trim();
  igAccountId = igAccountId.trim();
  if (!/^[\w.\-|]{20,600}$/.test(token)) throw new IgError('Ye token sahi format ka nahi lag raha.', 400);
  if (igAccountId && !/^\d{5,25}$/.test(igAccountId)) throw new IgError('Instagram account ID sirf number hota hai (jaise 17841456032677731).', 400);
  const order: IgHost[] = /^EAA/.test(token) ? ['fb', 'ig'] : ['ig', 'fb'];
  const tryHost = (h: IgHost) => (h === 'fb' ? whoAmIFb(env, token, igAccountId) : whoAmI(env, token));
  let acc: { id: string; username: string };
  let host: IgHost = order[0];
  try { acc = await tryHost(order[0]); }
  catch (e) {
    // only a "token not understood" answer (error 190) is worth trying on the other host; otherwise the first error is the useful one
    if (!(e instanceof IgError) || e.code !== 190) throw e;
    try { acc = await tryHost(order[1]); host = order[1]; } catch { throw e; }
  }
  await setSetting(env, 'ig_host', host);
  await setSetting(env, 'ig_token', await encrypt(env.TOKEN_ENC_KEY, token));
  await setSetting(env, 'ig_user', acc.id);
  await setSetting(env, 'ig_name', acc.username);
  await setSetting(env, 'ig_since', String(Date.now()));
  await setSetting(env, 'ig_exp', expiresInSec > 0 ? String(Date.now() + expiresInSec * 1000) : '');
  await setSetting(env, 'ig_bad', '');
  await setSetting(env, 'ig_refresh_at', '');
  tokMemo.delete(env.DB as object);
  await audit(env, 'instagram_connect', 'L0', 'ok');
  return acc;
}

/**
 * Instagram tokens last 60 days; a refresh adds 60 more. Needs a token that is at least 24 hours old and not yet expired, so this is tried
 * at most once every 2 days, and only when the token is within 20 days of ending (or its end date is not known). Never throws.
 */
export async function refreshTokenIfDue(env: Env, now = Date.now()): Promise<boolean> {
  try {
    if (!env.TOKEN_ENC_KEY) return false;
    const st = await igStatus(env);
    if (!st.connected) return false;
    if ((await getSetting(env, 'ig_host')) === 'fb') return false; // Unified Login tokens are not refreshed this way (system-user tokens do not expire)
    if (st.exp && st.exp - now > 20 * 86_400_000) return false;
    if (now - (Number(await getSetting(env, 'ig_refresh_at')) || 0) < 2 * 86_400_000) return false;
    await setSetting(env, 'ig_refresh_at', String(now)); // claim first
    const { token } = await creds(env);
    const q = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token });
    const res = await fetch(`https://graph.instagram.com/refresh_access_token?${q}`, { signal: AbortSignal.timeout(20000) });
    const d = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || !d?.access_token) return false; // too new, or already expired: the next API call finds out and shows "dobara jodo"
    await setSetting(env, 'ig_token', await encrypt(env.TOKEN_ENC_KEY, String(d.access_token)));
    await setSetting(env, 'ig_exp', Number(d.expires_in) > 0 ? String(now + Number(d.expires_in) * 1000) : '');
    tokMemo.delete(env.DB as object);
    await audit(env, 'instagram_token', 'L0', 'refreshed');
    return true;
  } catch (e) { if (!(e instanceof IgNotConnected)) console.error('instagram refresh failed', String(e).slice(0, 120)); return false; }
}

export async function disconnect(env: Env): Promise<void> {
  tokMemo.delete(env.DB as object);
  for (const k of ['ig_token', 'ig_user', 'ig_host', 'ig_name', 'ig_since', 'ig_exp', 'ig_bad', 'ig_state', 'ig_auto_reply', 'ig_auto_hide', 'ig_refresh_at']) await setSetting(env, k, '');
  await audit(env, 'instagram_disconnect', 'L0', 'ok');
}

export interface IgStatus { oauth: boolean; paste: boolean; connected: boolean; bad: boolean; user: string; username: string; since: number; exp: number }
export async function igStatus(env: Env): Promise<IgStatus> {
  const { results } = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ig_token','ig_user','ig_name','ig_since','ig_exp','ig_bad')").all<{ key: string; value: string }>();
  const m: Record<string, string> = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const has = !!(m.ig_token && m.ig_user);
  return { oauth: igOauthReady(env), paste: !!env.TOKEN_ENC_KEY, connected: has && m.ig_bad !== '1', bad: has && m.ig_bad === '1', user: m.ig_user ?? '', username: m.ig_name ?? '', since: Number(m.ig_since) || 0, exp: Number(m.ig_exp) || 0 };
}

// ---------------------------------------------------------------- calling the API

const tokMemo = new WeakMap<object, { enc: string; tok: string }>();

async function creds(env: Env): Promise<{ token: string; user: string; host: IgHost }> {
  if (!env.TOKEN_ENC_KEY) throw new IgNotConnected();
  const { results } = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ig_token','ig_user','ig_bad','ig_host')").all<{ key: string; value: string }>();
  const m: Record<string, string> = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const host: IgHost = m.ig_host === 'fb' ? 'fb' : 'ig';
  if (!m.ig_token || !m.ig_user || m.ig_bad === '1') throw new IgNotConnected();
  const hit = tokMemo.get(env.DB as object);
  if (hit && hit.enc === m.ig_token) return { token: hit.tok, user: m.ig_user, host };
  let tok: string;
  try { tok = await decrypt(env.TOKEN_ENC_KEY, m.ig_token); } catch { throw new IgNotConnected(); }
  tokMemo.set(env.DB as object, { enc: m.ig_token, tok });
  return { token: tok, user: m.ig_user, host };
}

async function markBad(env: Env): Promise<void> {
  tokMemo.delete(env.DB as object);
  await setSetting(env, 'ig_bad', '1');
  await audit(env, 'instagram_token', 'L0', 'expired');
  await alertBoss(env, 'ig_token_bad', 'Instagram ka login expire ya cancel ho gaya. Dashboard > Instagram > "Instagram jodo" dabao aur dobara login karo. Tab tak Instagram ke automatic kaam ruke rahenge.');
}

export type IgParams = Record<string, string | number | boolean | undefined>;

/** Calls the Graph API as Boss's Instagram account. "{me}" in the path is his Instagram account id. Never logs the token or the URL. */
export async function igCall(env: Env, method: 'GET' | 'POST' | 'DELETE', path: string, params: IgParams = {}): Promise<any> {
  const { token, user, host } = await creds(env);
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  q.set('access_token', token);
  const url = `${igBase(env, host)}/${path.replace('{me}', user)}`;
  const res = method === 'POST'
    ? await fetch(url, { method, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: q, signal: AbortSignal.timeout(25000) })
    : await fetch(`${url}?${q}`, { method, signal: AbortSignal.timeout(25000) });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || data?.error) {
    const code = data?.error?.code;
    if (code === 190 || res.status === 401) { await markBad(env); throw new IgNotConnected(); }
    throw graphError(res.status, data);
  }
  return data;
}