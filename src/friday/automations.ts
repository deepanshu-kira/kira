import type { Env } from '../types.ts';
import { audit } from '../db.ts';
import { parseHHMM } from './schedule.ts';
import { fmt12 } from '../lib/time.ts';
import { ToolRefusal } from '../tools/errors.ts';

// Plain-language automations ("har Sunday channel report"). The model turns Boss's words into a strict schedule string
// ("daily 8:30am" or "weekly sunday 9am") plus a task. This file only validates and stores; it never runs anything.

const DOW: Record<string, number> = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, thu: 4, wed: 3, thursday: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const DAY_HI = ['Ravivar', 'Somvar', 'Mangalvar', 'Budhvar', 'Guruvar', 'Shukravar', 'Shanivar'];
export const MAX_AUTOMATIONS = 10;

export interface Auto { id: number; kind: 'daily' | 'weekly'; dow: number | null; slot: number; task: string; last_day: string | null }

export function parseWhen(s: string): { kind: 'daily' | 'weekly'; dow: number | null; slot: number } | null {
  const t = s.trim().toLowerCase().replace(/\s+/g, ' ');
  let m = /^daily (\d{1,2}(?::\d{2})?(?: ?[ap]\.?m\.?)?)$/.exec(t);
  if (m) { const slot = parseHHMM(m[1]); return slot === null ? null : { kind: 'daily', dow: null, slot }; }
  m = /^weekly ([a-z]+) (\d{1,2}(?::\d{2})?(?: ?[ap]\.?m\.?)?)$/.exec(t);
  if (m && m[1] in DOW) { const slot = parseHHMM(m[2]); return slot === null ? null : { kind: 'weekly', dow: DOW[m[1]], slot }; }
  return null;
}

export const describeAuto = (a: Pick<Auto, 'kind' | 'dow' | 'slot'>) => `${a.kind === 'daily' ? 'roz' : `har ${DAY_HI[a.dow ?? 0]}`} ${fmt12(a.slot)}`;

export async function listAutomations(env: Env): Promise<Auto[]> {
  const { results } = await env.DB.prepare('SELECT id,kind,dow,slot,task,last_day FROM automations WHERE active=1 ORDER BY slot').all<Auto>();
  return results;
}

export async function addAutomation(env: Env, when: string, task: string): Promise<{ id: number; text: string }> {
  const w = parseWhen(when);
  if (!w) throw new ToolRefusal('Samay samajh nahi aaya. "daily 8:30am" ya "weekly sunday 9am" jaisa chahiye.');
  const t = task.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (t.length < 5) throw new ToolRefusal('Kaam thoda saaf likho.');
  if ((await listAutomations(env)).length >= MAX_AUTOMATIONS) throw new ToolRefusal(`Max ${MAX_AUTOMATIONS} automations. Pehle koi hatao.`);
  const r = await env.DB.prepare('INSERT INTO automations(kind,dow,slot,task,created_at) VALUES(?,?,?,?,?)').bind(w.kind, w.dow, w.slot, t, Date.now()).run();
  await audit(env, 'automation_add', 'L2', 'ok', `id=${r.meta.last_row_id}`);
  return { id: Number(r.meta.last_row_id), text: `${describeAuto(w)}: ${t}` };
}

export async function deleteAutomation(env: Env, id: number): Promise<boolean> {
  const r = await env.DB.prepare('UPDATE automations SET active=0 WHERE id=? AND active=1').bind(id).run();
  if ((r.meta.changes ?? 0) > 0) { await audit(env, 'automation_delete', 'L2', 'ok', `id=${id}`); return true; }
  return false;
}

/** The next automation due right now, claimed so it runs at most once per IST day. Null if none. */
export async function claimDueAutomation(env: Env, p: { day: string; dow: number; min: number }): Promise<Auto | null> {
  const { results } = await env.DB.prepare(
    `SELECT id,kind,dow,slot,task,last_day FROM automations WHERE active=1 AND (kind='daily' OR dow=?) AND slot<=? AND ?<slot+40 AND (last_day IS NULL OR last_day<>?) ORDER BY slot LIMIT 3`,
  ).bind(p.dow, p.min, p.min, p.day).all<Auto>();
  for (const a of results) {
    const c = await env.DB.prepare('UPDATE automations SET last_day=? WHERE id=? AND (last_day IS NULL OR last_day<>?)').bind(p.day, a.id, p.day).run();
    if ((c.meta.changes ?? 0) === 1) return a;
  }
  return null;
}
