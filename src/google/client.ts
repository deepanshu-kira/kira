import type { Env } from '../types.ts';
import { getSetting, setSetting, audit } from '../db.ts';
import { decrypt, encrypt } from '../security/crypto.ts';
import { randomId } from '../security/auth.ts';

export class GoogleNotConnected extends Error {}
export class GoogleNeedsWrite extends Error {}

// Read-only scopes by default. Phase 8 adds write scopes ONLY when Boss runs /connect_google write; every write still needs approval (L2).
export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly', // v5.2: views, watch time, retention, traffic sources (also enable "YouTube Analytics API" in Google Cloud)
];
export const SCOPES_WRITE = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/youtube.upload', // video upload (Short or normal); needs /connect_google write again once
];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const redirectUri = (env: Env) => env.PUBLIC_URL.replace(/\/$/, '') + '/oauth/google/callback';

function need(env: Env): void {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.TOKEN_ENC_KEY) {
    throw new Error('Google secrets missing (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENC_KEY)');
  }
}

/** One-time login link; state is single use and expires in 10 minutes. */
export async function startConnect(env: Env, write = false): Promise<string> {
  need(env);
  const state = randomId(24);
  await setSetting(env, 'g_state', `${state}:${Date.now() + 10 * 60_000}:${write ? 'w' : 'r'}`);
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(env), response_type: 'code',
    scope: (write ? [...SCOPES, ...SCOPES_WRITE] : SCOPES).join(' '), access_type: 'offline', prompt: 'consent', state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenCall(env: Env, params: Record<string, string>): Promise<any> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, ...params }),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw Object.assign(new Error(`google token error: ${data?.error ?? res.status}`), { code: data?.error });
  return data;
}

// v5.6: the decrypted access token is kept in memory for its lifetime (per isolate). Every Google call used to read 2 settings and decrypt again, mail/calendar/YouTube alike.
const tokMemo = new WeakMap<object, { tok: string; exp: number }>();

/** v5.6: short read cache for Google answers (YouTube numbers, video lists). Any write (post/put/delete/upload) empties it, so Boss never sees his own change as stale. */
const readMemo = new WeakMap<object, Map<string, { at: number; v: unknown }>>();
export async function gcached<T>(env: Env, key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  let m = readMemo.get(env.DB as object);
  if (!m) { m = new Map(); readMemo.set(env.DB as object, m); }
  const hit = m.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  m.set(key, { at: Date.now(), v });
  if (m.size > 40) { const first = m.keys().next().value; if (first !== undefined) m.delete(first); }
  return v;
}
export const gcacheClear = (env: Env): void => { readMemo.delete(env.DB as object); };

async function saveAccess(env: Env, data: any): Promise<string> {
  tokMemo.set(env.DB as object, { tok: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
  await setSetting(env, 'g_access', await encrypt(env.TOKEN_ENC_KEY!, data.access_token));
  await setSetting(env, 'g_access_exp', String(Date.now() + (Number(data.expires_in) || 3600) * 1000));
  return data.access_token as string;
}

export async function finishConnect(env: Env, code: string, state: string): Promise<boolean> {
  need(env);
  const saved = await getSetting(env, 'g_state');
  await setSetting(env, 'g_state', ''); // single use, even on failure
  const [s, exp, mode] = (saved ?? '').split(':');
  if (!s || s !== state || Number(exp) < Date.now()) return false;
  const data = await tokenCall(env, { code, grant_type: 'authorization_code', redirect_uri: redirectUri(env) });
  if (!data.refresh_token) throw new Error('no refresh_token returned (retry /connect_google)');
  await setSetting(env, 'g_refresh', await encrypt(env.TOKEN_ENC_KEY!, data.refresh_token));
  await saveAccess(env, data);
  await setSetting(env, 'g_write', mode === 'w' ? '1' : '0');
  await audit(env, 'google_connect', 'L0', mode === 'w' ? 'ok-write' : 'ok');
  return true;
}

export async function isConnected(env: Env): Promise<boolean> {
  return !!(await getSetting(env, 'g_refresh'));
}

export async function disconnect(env: Env): Promise<void> {
  const enc = await getSetting(env, 'g_refresh');
  if (enc && env.TOKEN_ENC_KEY) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: await decrypt(env.TOKEN_ENC_KEY, enc) }),
      });
    } catch { /* best effort */ }
  }
  tokMemo.delete(env.DB as object); gcacheClear(env);
  for (const k of ['g_refresh', 'g_access', 'g_access_exp', 'g_state', 'g_write']) await setSetting(env, k, '');
  await audit(env, 'google_disconnect', 'L0', 'ok');
}

async function accessToken(env: Env, force = false): Promise<string> {
  need(env);
  if (!force) {
    const m = tokMemo.get(env.DB as object);
    if (m && m.exp > Date.now() + 60_000) return m.tok;
    const enc = await getSetting(env, 'g_access');
    const exp = Number((await getSetting(env, 'g_access_exp')) ?? 0);
    if (enc && exp > Date.now() + 60_000) { const tok = await decrypt(env.TOKEN_ENC_KEY!, enc); tokMemo.set(env.DB as object, { tok, exp }); return tok; }
  }
  const rEnc = await getSetting(env, 'g_refresh');
  if (!rEnc) throw new GoogleNotConnected();
  try {
    return await saveAccess(env, await tokenCall(env, { grant_type: 'refresh_token', refresh_token: await decrypt(env.TOKEN_ENC_KEY!, rEnc) }));
  } catch (e: any) {
    if (e?.code === 'invalid_grant') { tokMemo.delete(env.DB as object); // revoked, or OAuth app still in "Testing" (7-day expiry)
      await setSetting(env, 'g_refresh', '');
      throw new GoogleNotConnected();
    }
    throw e;
  }
}

/** GET a Google API URL as the owner. Refreshes once on 401. */
export async function gget(env: Env, url: string): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken(env, attempt > 0)}` }, signal: AbortSignal.timeout(20000) });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) throw new Error(`google api ${res.status}: ${(await res.text()).slice(0, 150)}`);
    return res.json();
  }
  throw new GoogleNotConnected();
}

export async function writeEnabled(env: Env): Promise<boolean> {
  return (await getSetting(env, 'g_write')) === '1';
}

/** POST JSON to a Google API as the owner. Only ever called from L2 tools after Boss approved the exact content. */
export async function gpost(env: Env, url: string, body: unknown): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: 'POST', headers: { authorization: `Bearer ${await accessToken(env, attempt > 0)}`, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 403 && /insufficient|scope|permission/i.test(t)) throw new GoogleNeedsWrite();
      throw new Error(`google api ${res.status}: ${t}`);
    }
    gcacheClear(env);
    return res.json();
  }
  throw new GoogleNotConnected();
}

/** PUT JSON to a Google API as the owner (used to edit a video's title/description/tags after approval). */
export async function gput(env: Env, url: string, body: unknown): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: 'PUT', headers: { authorization: `Bearer ${await accessToken(env, attempt > 0)}`, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 403 && /insufficient|scope|permission/i.test(t)) throw new GoogleNeedsWrite();
      throw new Error(`google api ${res.status}: ${t}`);
    }
    gcacheClear(env);
    return res.json();
  }
  throw new GoogleNotConnected();
}

/**
 * Starts a YouTube RESUMABLE upload and returns the one-time session URL. The Worker never touches the video bytes:
 * the phone PUTs the file straight to that URL (it carries its own upload id, so no token is handed to the phone).
 */
export async function gresumable(env: Env, url: string, metadata: unknown, size: number, mime: string, origin = ''): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await accessToken(env, attempt > 0)}`, 'content-type': 'application/json; charset=UTF-8',
        ...(size > 0 ? { 'x-upload-content-length': String(size) } : {}), 'x-upload-content-type': mime,
        ...(origin ? { origin } : {}), // a browser may send the bytes to the session only from this origin (CORS)
      },
      body: JSON.stringify(metadata), signal: AbortSignal.timeout(20000),
    });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 403 && /insufficient|scope|permission/i.test(t)) throw new GoogleNeedsWrite();
      throw new Error(`google api ${res.status}: ${t}`);
    }
    gcacheClear(env);
    const loc = res.headers.get('location');
    if (!loc || !loc.startsWith('https://')) throw new Error('google upload: session URL nahi mila');
    return loc;
  }
  throw new GoogleNotConnected();
}

/** DELETE a Google API resource as the owner (comment, playlist item, video, playlist ...). Only called from L2 tools after approval. */
export async function gdelete(env: Env, url: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { method: 'DELETE', headers: { authorization: `Bearer ${await accessToken(env, attempt > 0)}` }, signal: AbortSignal.timeout(20000) });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok && res.status !== 204) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 403 && /insufficient|scope|permission/i.test(t)) throw new GoogleNeedsWrite();
      throw new Error(`google api ${res.status}: ${t}`);
    }
    gcacheClear(env);
    return;
  }
  throw new GoogleNotConnected();
}

/** POST raw bytes or text (thumbnail image, caption file). content-type is whatever the API expects. */
export async function gpostRaw(env: Env, url: string, body: BodyInit, contentType: string): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${await accessToken(env, attempt > 0)}`, 'content-type': contentType }, body, signal: AbortSignal.timeout(30000) });
    if (res.status === 401 && attempt === 0) continue;
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 403 && /insufficient|scope|permission/i.test(t)) throw new GoogleNeedsWrite();
      throw new Error(`google api ${res.status}: ${t}`);
    }
    gcacheClear(env);
    return res.json().catch(() => ({}));
  }
  throw new GoogleNotConnected();
}
