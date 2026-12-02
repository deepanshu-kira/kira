import type { Env } from '../types.ts';

// Firebase Cloud Messaging (HTTP v1). Needs the FCM_SERVICE_ACCOUNT secret (the service-account JSON). Without it every call is a no-op.
interface ServiceAccount { client_email: string; private_key: string; project_id: string }

const b64u = (b: ArrayBuffer | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function importKey(pem: string): Promise<CryptoKey> {
  const der = Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/** Signed JWT (RS256) that Google exchanges for an access token. */
export async function signJwt(sa: ServiceAccount, nowSec: number): Promise<string> {
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3300,
  }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importKey(sa.private_key), new TextEncoder().encode(`${head}.${claim}`));
  return `${head}.${claim}.${b64u(sig)}`;
}

let cached: { key: string; token: string; exp: number } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (cached && cached.key === sa.client_email && cached.exp > now + 60_000) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await signJwt(sa, Math.floor(now / 1000)) }),
    signal: AbortSignal.timeout(15000),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !j.access_token) throw new Error(`fcm token ${res.status}`);
  cached = { key: sa.client_email, token: j.access_token, exp: now + (Number(j.expires_in) || 3000) * 1000 };
  return cached.token;
}

export interface PushMsg { title?: string; body?: string; data?: Record<string, string> }

/**
 * Best effort: never throws. With title+body it is a visible notification (high priority). Data-only pushes
 * (title missing) just wake the app to fetch its outbox; Android may delay those, so the app also checks when opened.
 * Returns how many devices accepted it.
 */
export async function pushToDevices(env: Env, m: PushMsg): Promise<number> {
  if (!env.FCM_SERVICE_ACCOUNT) return 0;
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT) as ServiceAccount;
    const { results } = await env.DB.prepare('SELECT p.token_hash AS h, p.fcm_token AS t FROM device_push p JOIN devices d ON d.token_hash=p.token_hash WHERE d.revoked=0 LIMIT 5')
      .all<{ h: string; t: string }>();
    if (!results.length) return 0;
    const bearer = await accessToken(sa);
    let ok = 0;
    for (const r of results) {
      const message: Record<string, unknown> = { token: r.t, android: { priority: 'HIGH' }, ...(m.data ? { data: m.data } : {}) };
      if (m.title) message.notification = { title: m.title.slice(0, 60), body: (m.body ?? '').slice(0, 180) };
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message }), signal: AbortSignal.timeout(10000),
      });
      if (res.ok) ok++;
      else if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM device_push WHERE token_hash=?').bind(r.h).run();
      else console.error('fcm send failed', res.status);
    }
    return ok;
  } catch (e) {
    console.error('fcm failed', String(e).slice(0, 150));
    return 0;
  }
}
