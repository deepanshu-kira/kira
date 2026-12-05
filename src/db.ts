import type { Env } from './types.ts';
import { redact } from './security/filter.ts';
import { istDateKey } from './lib/time.ts';

/** v5.6: per-isolate cache of the AI provider state (order, on/off, health, today's usage), keyed by the DB binding. Any write through the helpers below that touches it drops it. */
export const aiCache = new WeakMap<object, unknown>();

export async function getSetting(env: Env, key: string): Promise<string | null> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first<{ value: string }>();
  return r?.value ?? null;
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  if (key.startsWith('ai_')) aiCache.delete(env.DB as object);
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(key, value).run();
}

export async function isStopped(env: Env): Promise<boolean> {
  return (await getSetting(env, 'stop')) === '1';
}

export async function audit(env: Env, tool: string, level: string, status: string, detail = ''): Promise<void> {
  try {
    await env.DB.prepare('INSERT INTO audit(ts,tool,level,status,detail) VALUES(?,?,?,?,?)')
      .bind(Date.now(), tool, level, status, redact(detail).slice(0, 500)).run();
  } catch (e) {
    console.error('audit failed', String(e));
  }
}

export async function bumpUsage(env: Env, provider: string): Promise<void> {
  aiCache.delete(env.DB as object);
  await env.DB.prepare(
    'INSERT INTO ai_usage(day,provider,calls) VALUES(?,?,1) ON CONFLICT(day,provider) DO UPDATE SET calls=calls+1',
  ).bind(istDateKey(), provider).run();
}

/** v5.11: counters for a chosen day key (YouTube's quota day is the Pacific date, see lib/time.ts ptDateKey). Same table, so old rows are untouched. */
export async function getUsageOn(env: Env, provider: string, day: string): Promise<number> {
  const r = await env.DB.prepare('SELECT calls FROM ai_usage WHERE day=? AND provider=?').bind(day, provider).first<{ calls: number }>();
  return r?.calls ?? 0;
}
export async function addUsageOn(env: Env, provider: string, n: number, day: string): Promise<void> {
  await env.DB.prepare('INSERT INTO ai_usage(day,provider,calls) VALUES(?,?,?) ON CONFLICT(day,provider) DO UPDATE SET calls=calls+?').bind(day, provider, n, n).run();
}

export async function getUsage(env: Env, provider: string): Promise<number> {
  const r = await env.DB.prepare('SELECT calls FROM ai_usage WHERE day=? AND provider=?')
    .bind(istDateKey(), provider).first<{ calls: number }>();
  return r?.calls ?? 0;
}

/** Add n units to a daily counter (used for YouTube quota units). */
export async function addUsage(env: Env, provider: string, n: number): Promise<void> {
  aiCache.delete(env.DB as object);
  await env.DB.prepare(
    'INSERT INTO ai_usage(day,provider,calls) VALUES(?,?,?) ON CONFLICT(day,provider) DO UPDATE SET calls=calls+?',
  ).bind(istDateKey(), provider, n, n).run();
}
