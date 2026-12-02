// Test helpers: a D1-compatible wrapper over node:sqlite (runs the REAL schema.sql) and a scripted fetch.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { Env } from '../src/types.ts';

export function makeDb() {
  const db = new DatabaseSync(':memory:');
  const exec = () => db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  exec();
  const isSelect = (sql: string) => /^\s*(select|with)\b/i.test(sql);
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql, args,
    bind: (...a: unknown[]) => stmt(sql, a),
    async first() { return (db.prepare(sql).get(...(args as any[])) as any) ?? null; },
    async all() { return { results: db.prepare(sql).all(...(args as any[])) as any[], meta: {} }; },
    async run() { const r = db.prepare(sql).run(...(args as any[])); return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  const D1 = {
    prepare: (sql: string) => stmt(sql),
    async batch(list: ReturnType<typeof stmt>[]) {
      const out: any[] = [];
      db.exec('BEGIN');
      try { for (const s of list) out.push(isSelect(s.sql) ? await s.all() : await s.run()); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      return out;
    },
  };
  return { db, D1: D1 as unknown as D1Database, reapplySchema: exec };
}

export function makeEnv(D1: D1Database, extra: Partial<Env> = {}): Env {
  return {
    DB: D1, OWNER_CHAT_ID: '1', TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_WEBHOOK_SECRET: 's',
    STOCKKY_BASE_URL: 'https://stk.test', STOCKKY_KIRA_PREFIX: '/api/kira',
    AI_DAILY_CAP: '800', GROQ_DAILY_CAP: '800', MODEL_REASON: 'x', MODEL_FAST: 'x', GROQ_MODEL: 'x', EMBED_MODEL: 'x', EMBED_DIMS: '1024', MAX_FACTS: '10', PUBLIC_URL: 'https://k.test',
    ...extra,
  } as unknown as Env;
}

export interface Sent { text: string; silent: boolean }
/** Replaces global fetch. `routes` maps a URL substring to a body (object -> JSON, string -> text) or a function. */
export function stubFetch(routes: Record<string, unknown | ((url: string) => unknown)>) {
  const sent: Sent[] = [];
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    calls.push(url);
    if (url.startsWith('https://api.telegram.org/')) {
      if (typeof init.body !== 'string') { sent.push({ text: '[document] ' + String(init.body.get?.('caption') ?? ''), silent: false }); return new Response('{"ok":true}'); }
      const b = JSON.parse(init.body);
      sent.push({ text: b.text, silent: !!b.disable_notification });
      return new Response('{"ok":true}');
    }
    for (const [k, v] of Object.entries(routes)) {
      if (url.includes(k)) {
        const val = typeof v === 'function' ? (v as (u: string) => unknown)(url) : v;
        if (val instanceof Response) return val;
        return typeof val === 'string' ? new Response(val) : new Response(JSON.stringify(val), { headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response('not stubbed: ' + url, { status: 404 });
  }) as typeof fetch;
  return { sent, calls, restore: () => { globalThis.fetch = real; } };
}
