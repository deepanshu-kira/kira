import { safeEqual } from './auth.ts';

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** Signature = HMAC-SHA256(secret, `${timestampSeconds}.${rawBody}`), lowercase hex. */
export async function signHmac(secret: string, ts: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${body}`)));
}

/** Valid only if the timestamp is within `windowSec` of now AND the signature matches (constant time). */
export async function verifyHmac(secret: string, ts: string, body: string, sig: string, nowMs = Date.now(), windowSec = 300): Promise<boolean> {
  if (!/^\d{9,12}$/.test(ts)) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > windowSec) return false;
  return safeEqual(await signHmac(secret, ts, body), sig.trim().toLowerCase());
}
