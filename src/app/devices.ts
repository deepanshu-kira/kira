import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';
import { randomId, safeEqual } from '../security/auth.ts';

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

/** An 8-character pairing code (made in the app's Settings, or by Telegram /pair), valid 10 minutes, usable once. Only its hash is stored. */
/** v5.8.3: no 0/O/1/I/L in a code, so nobody mistypes it from the Telegram message. */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeCode(len = 8): string {
  let out = '';
  while (out.length < len) for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) if (b < 248 && out.length < len) out += CODE_CHARS[b % CODE_CHARS.length]; // 248 = 31 * 8: every character equally likely
  return out;
}

export async function createPairCode(env: Env): Promise<string> {
  const code = makeCode(8);
  // v5.8.3: asking for a NEW code is something only Boss can do (Telegram or a paired phone), so it also lifts a pairing lock left by earlier wrong tries.
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'pair_lock%' OR key LIKE 'pair_fail%'").run();
  await env.DB.prepare('DELETE FROM pair_codes WHERE expires_at < ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO pair_codes(code_hash,expires_at) VALUES(?,?)').bind(await sha256Hex(code), Date.now() + 10 * 60_000).run();
  return code;
}

const MAX_FAILS = 5, LOCK_MS = 10 * 60_000;

/** Milliseconds left of a pairing lock (5 wrong codes), 0 when pairing is open. */
export async function pairLockLeftMs(env: Env, ip = ''): Promise<number> {
  const x = ip ? `:${ip}` : '';
  return Math.max(0, Number((await getSetting(env, `pair_lock${x}`)) ?? 0) - Date.now());
}

/** Returns a new device token (shown once, only its hash is kept) or null. 5 wrong codes lock pairing for 10 minutes. */
export async function redeemPairCode(env: Env, code: string, name: string, ip = ''): Promise<string | null> {
  const x = ip ? `:${ip}` : ''; // lock per IP: koi bahar wala Boss ki pairing band nahi kar sakta
  if ((await pairLockLeftMs(env, ip)) > 0) return null;
  // v5.0: an owner-set SETUP_KEY (12+ characters, a Worker secret) also pairs a device, so the first phone does not need Telegram. Same 5-wrong-tries lock.
  const viaKey = !!env.SETUP_KEY && env.SETUP_KEY.length >= 12 && await safeEqual(code.trim(), env.SETUP_KEY);
  const claim = viaKey ? { meta: { changes: 1 } }
    : await env.DB.prepare('DELETE FROM pair_codes WHERE code_hash=? AND expires_at>?').bind(await sha256Hex(code.replace(/[\s-]/g, '').toUpperCase()), Date.now()).run(); // spaces and dashes typed by mistake are ignored
  if ((claim.meta.changes ?? 0) !== 1) {
    const lastFail = Number((await getSetting(env, `pair_fail_at${x}`)) ?? 0);
    const fails = (Date.now() - lastFail > LOCK_MS ? 0 : Number((await getSetting(env, `pair_fails${x}`)) ?? 0)) + 1;
    await setSetting(env, `pair_fail_at${x}`, String(Date.now()));
    if (fails >= MAX_FAILS) { await setSetting(env, `pair_lock${x}`, String(Date.now() + LOCK_MS)); await setSetting(env, `pair_fails${x}`, '0'); await audit(env, 'pair', 'L0', 'locked'); }
    else await setSetting(env, `pair_fails${x}`, String(fails));
    return null;
  }
  await setSetting(env, `pair_fails${x}`, '0');
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO devices(token_hash,name,created_at) VALUES(?,?,?)').bind(await sha256Hex(token), name.replace(/[^\w .-]/g, '').slice(0, 30) || 'phone', Date.now()).run();
  await audit(env, 'pair', 'L0', 'ok', name.slice(0, 30));
  return token;
}

/** Device id (token hash) for a valid, non-revoked bearer token, else null. */
export async function authDevice(env: Env, bearer: string | undefined): Promise<string | null> {
  const t = /^Bearer\s+([0-9a-f]{64})$/i.exec(bearer ?? '')?.[1];
  if (!t) return null;
  const h = await sha256Hex(t.toLowerCase());
  const r = await env.DB.prepare('SELECT 1 AS ok FROM devices WHERE token_hash=? AND revoked=0').bind(h).first();
  return r ? h : null;
}

export interface DeviceRow { id: string; name: string; created_at: number; revoked: number }
export async function listDevices(env: Env): Promise<DeviceRow[]> {
  const { results } = await env.DB.prepare('SELECT substr(token_hash,1,6) AS id, name, created_at, revoked FROM devices ORDER BY created_at').all<DeviceRow>();
  return results;
}
/** Revoke by the 6-character id from listDevices. Also forgets its push token. */
export async function revokeDevice(env: Env, id: string): Promise<boolean> {
  if (!/^[0-9a-f]{6}$/.test(id)) return false;
  const r = await env.DB.prepare("UPDATE devices SET revoked=1 WHERE substr(token_hash,1,6)=? AND revoked=0").bind(id).run();
  await env.DB.prepare('DELETE FROM device_push WHERE substr(token_hash,1,6)=?').bind(id).run();
  if ((r.meta.changes ?? 0) > 0) { await audit(env, 'device_revoke', 'L0', 'ok', id); return true; }
  return false;
}
