// Phase 16: Fitness data layer. The browser app (public/fitness) is the ONLY writer of the plan state (`fit_state`).
// Everything KIRA logs itself (chat, Telegram, voice) is queued as a small "op" (`fit_ops`) that the app applies to its own state and acknowledges.
// Until an op is acknowledged, KIRA adds it on top when it answers, so "paani 2 glass" is visible at once.
// Everything read from the app (plan text, custom tasks, food names) is untrusted DATA: it is clipped here and never becomes an instruction.
import type { Env } from '../types.ts';
import { changed, clip } from '../life/store.ts';
import { validDay } from '../life/logic.ts';

export const WATER_GOAL = 12;           // glasses a day (the app's own goal)
const MAX_STATE = 200_000;              // same cap the app uses before it refuses to sync
const MAX_PENDING = 150;                // un-applied ops allowed at once (the app being closed for days must not grow this forever)
const ID_RE = /^[a-z0-9:]{1,24}$/i;

export interface PlanTask { id: string; t: string }
export interface PlanMeal { id: string; t: string; x: string; k: number; p: number }
export interface PlanWorkout { k: string; t: string; kc: number; it: { id: string; n: string; s: number }[] }
export interface PlanDay { ph: number; md: string; pc: number; t: PlanTask[]; m: PlanMeal[]; w: PlanWorkout | null }
export interface HistDay { pc: number; e: number; b: number; wa: number }
export interface PlanTop { tg: number; pt: number; tw: number; wt: number; sk: number; best: number; gn: string; gd: string; st: string; wg: number }
export interface PlanExport { days: Record<string, PlanDay>; hist: Record<string, HistDay>; top: PlanTop }

/** The parts of the app's state KIRA reads. Everything is optional because the blob is only trusted after clamping. */
export interface FitData {
  done?: Record<string, Record<string, boolean>>;
  water?: Record<string, number>;
  log?: Record<string, { k?: string; w?: string }>;
  extra?: Record<string, { n?: string; k?: number; p?: number }[]>;
  custom?: Record<string, { t?: string; d?: boolean }[]>;
  start?: string; goalDate?: string; goalName?: string; tw?: number; tgt?: number;
}

const num = (v: unknown, a: number, b: number, d = 0): number => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const arr = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const day = (s: unknown): boolean => typeof s === 'string' && validDay(s);

/** Rebuilds the plan export from known fields only (strings clipped, numbers clamped). Returns null when it is not usable. */
export function cleanPlan(raw: unknown): PlanExport | null {
  const r = rec(raw);
  if (!r.days || typeof r.days !== 'object') return null;
  const days: Record<string, PlanDay> = {};
  for (const [d, v] of Object.entries(rec(r.days)).slice(0, 12)) {
    if (!day(d)) continue;
    const x = rec(v), w = x.w && typeof x.w === 'object' ? rec(x.w) : null;
    days[d] = {
      ph: Math.round(num(x.ph, -1, 2, 0)),
      md: ['home', 'road', 'hotel', 'rest'].includes(x.md) ? x.md : 'home',
      pc: Math.round(num(x.pc, 0, 100)),
      t: arr(x.t, 20).filter((a) => ID_RE.test(String(rec(a).id))).map((a) => ({ id: String(a.id), t: clip(a.t, 120) })),
      m: arr(x.m, 8).filter((a) => ID_RE.test(String(rec(a).id))).map((a) => ({ id: String(a.id), t: clip(a.t, 40), x: clip(a.x, 200), k: Math.round(num(a.k, 0, 5000)), p: Math.round(num(a.p, 0, 500)) })),
      w: w ? { k: clip(w.k, 4), t: clip(w.t, 60), kc: Math.round(num(w.kc, 0, 3000)), it: arr(w.it, 14).filter((a) => ID_RE.test(String(rec(a).id))).map((a) => ({ id: String(a.id), n: clip(a.n, 40), s: Math.round(num(a.s, 0, 30)) })) } : null,
    };
  }
  const hist: Record<string, HistDay> = {};
  for (const [d, v] of Object.entries(rec(r.hist)).slice(0, 20)) {
    if (!day(d)) continue;
    const x = rec(v);
    hist[d] = { pc: Math.round(num(x.pc, 0, 100)), e: Math.round(num(x.e, 0, 9000)), b: Math.round(num(x.b, 0, 9000)), wa: Math.round(num(x.wa, 0, 40)) };
  }
  const t = rec(r.top);
  const top: PlanTop = {
    tg: Math.round(num(t.tg, 1000, 4000, 1850)), pt: Math.round(num(t.pt, 40, 300, 120)), tw: Math.round(num(t.tw, 30, 200, 0)), wt: Math.round(num(t.wt, 30, 200, 0) * 10) / 10,
    sk: Math.round(num(t.sk, 0, 5000)), best: Math.round(num(t.best, 0, 5000)), gn: clip(t.gn, 40), gd: day(t.gd) ? String(t.gd) : '', st: day(t.st) ? String(t.st) : '', wg: Math.round(num(t.wg, 1, 40, WATER_GOAL)),
  };
  return { days, hist, top };
}

export interface FitRow { data: FitData; raw: string; u: number; plan: PlanExport | null; syncedAt: number }

export async function loadFit(env: Env): Promise<FitRow | null> {
  const r = await env.DB.prepare('SELECT data,u,plan,synced_at FROM fit_state WHERE id=1').first<{ data: string; u: number; plan: string; synced_at: number }>();
  if (!r) return null;
  let data: FitData = {}, plan: PlanExport | null = null;
  try { data = rec(JSON.parse(r.data)) as FitData; } catch { /* a damaged blob reads as empty; the app will push a good one */ }
  try { plan = cleanPlan(JSON.parse(r.plan)); } catch { /* same */ }
  return { data, raw: r.data, u: r.u, plan, syncedAt: r.synced_at };
}

export type SaveResult = { ok: true; u: number } | { ok: false; status: 400 | 409 | 413; error: string; u?: number };

/** The app pushes its whole state. Last change wins (like the original cloud sync), judged by the app's own `u` timestamp. */
export async function saveFit(env: Env, body: unknown, now = Date.now()): Promise<SaveResult> {
  const b = rec(body);
  if (typeof b.d !== 'string' || !b.d || b.d.length > MAX_STATE) return { ok: false, status: 413, error: 'data khali ya bahut bada hai' };
  let parsed: unknown;
  try { parsed = JSON.parse(b.d); } catch { return { ok: false, status: 400, error: 'data JSON nahi hai' }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400, error: 'data galat shape ka hai' };
  const u = Math.round(num(b.u, 0, 4e12));
  const plan = cleanPlan(b.plan);
  const cur = await env.DB.prepare('SELECT u FROM fit_state WHERE id=1').first<{ u: number }>();
  if (cur && u < cur.u) return { ok: false, status: 409, error: 'server par naya data hai', u: cur.u };
  await env.DB.prepare(
    'INSERT INTO fit_state(id,data,u,plan,synced_at) VALUES(1,?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET data=excluded.data, u=excluded.u, plan=CASE WHEN ?5=1 THEN excluded.plan ELSE fit_state.plan END, synced_at=excluded.synced_at',
  ).bind(b.d, u, JSON.stringify(plan ?? {}), now, plan ? 1 : 0).run();
  await env.DB.prepare('DELETE FROM fit_ops WHERE applied=1 AND ts<?').bind(now - 14 * 86_400_000).run();
  return { ok: true, u };
}

/** Restores the state from a KIRA backup (plan is rebuilt the next time the app syncs). */
export async function restoreFit(env: Env, d: unknown, u: unknown, now = Date.now()): Promise<boolean> {
  if (typeof d !== 'string' || !d || d.length > MAX_STATE) return false;
  try { const o = JSON.parse(d); if (!o || typeof o !== 'object' || Array.isArray(o)) return false; } catch { return false; }
  await env.DB.prepare('INSERT INTO fit_state(id,data,u,plan,synced_at) VALUES(1,?1,?2,\'{}\',?3) ON CONFLICT(id) DO UPDATE SET data=excluded.data, u=excluded.u, synced_at=excluded.synced_at')
    .bind(d, Math.round(num(u, 0, 4e12)), now).run();
  return true;
}

// ================================================================ ops (KIRA -> app)
export type OpKind = 'water' | 'weight' | 'waist' | 'task' | 'custom' | 'food';
export interface Op { id: number; kind: OpKind; day: string; val: number; p: number; txt: string; ts: number }

export async function pendingOps(env: Env, limit = 100): Promise<Op[]> {
  const { results } = await env.DB.prepare('SELECT id,kind,day,val,p,txt,ts FROM fit_ops WHERE applied=0 ORDER BY id LIMIT ?').bind(limit).all<Op>();
  return results;
}

export async function queueOp(env: Env, op: { kind: OpKind; day: string; val?: number; p?: number; txt?: string }, now = Date.now()): Promise<boolean> {
  const n = await env.DB.prepare('SELECT COUNT(*) c FROM fit_ops WHERE applied=0').first<{ c: number }>();
  if ((n?.c ?? 0) >= MAX_PENDING) return false;
  await env.DB.prepare('INSERT INTO fit_ops(kind,day,val,p,txt,ts) VALUES(?,?,?,?,?,?)').bind(op.kind, op.day, op.val ?? 0, op.p ?? 0, clip(op.txt ?? '', 120), now).run();
  return true;
}

export async function ackOps(env: Env, ids: unknown): Promise<number> {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
  if (!list.length) return 0;
  const r = await env.DB.prepare(`UPDATE fit_ops SET applied=1 WHERE applied=0 AND id IN (${list.map(() => '?').join(',')})`).bind(...list).run();
  return changed(r) ? (r.meta.changes ?? 0) : 0;
}

// ================================================================ the picture KIRA answers from
export interface DayView {
  day: string; hasPlan: boolean; phase: number; mode: string;
  tasks: { id: string; t: string; d: boolean }[];
  meals: { id: string; t: string; x: string; k: number; p: number; d: boolean }[];
  workout: PlanWorkout | null; woDone: boolean;
  water: number; waterGoal: number; eat: number; protein: number;
  extras: { n: string; k: number }[]; customs: { t: string; d: boolean }[];
  goalKcal: number; goalProtein: number; streak: number; best: number;
  syncedAt: number; pending: number;
}

/** Today (or any day) from the app's last sync, with the not-yet-applied ops added on top. null = the app never synced. */
export async function dayView(env: Env, d: string): Promise<DayView | null> {
  const f = await loadFit(env);
  if (!f) return null;
  const ops = (await pendingOps(env)).filter((o) => o.day === d);
  const pd: PlanDay | undefined = f.plan?.days[d];
  const done: Record<string, boolean> = { ...rec(f.data.done?.[d]) };
  for (const o of ops) if (o.kind === 'task') done[o.txt] = true;
  const dn = (id: string) => !!done[id];
  const meals = (pd?.m ?? []).map((m) => ({ ...m, d: dn(m.id) }));
  const extras = arr(f.data.extra?.[d], 60).map((x) => ({ n: clip(x?.n, 60), k: Math.round(num(x?.k, 0, 5000)), p: Math.round(num(x?.p, 0, 500)) }));
  const foodOps = ops.filter((o) => o.kind === 'food');
  const eat = meals.filter((m) => m.d).reduce((a, m) => a + m.k, 0) + extras.reduce((a, x) => a + x.k, 0) + foodOps.reduce((a, o) => a + o.val, 0);
  const protein = meals.filter((m) => m.d).reduce((a, m) => a + m.p, 0) + extras.reduce((a, x) => a + x.p, 0) + foodOps.reduce((a, o) => a + o.p, 0);
  const water = Math.round(num(f.data.water?.[d], 0, 40)) + ops.filter((o) => o.kind === 'water').reduce((a, o) => a + o.val, 0);
  const customs = [
    ...arr(f.data.custom?.[d], 60).map((x) => ({ t: clip(x?.t, 120), d: !!x?.d })),
    ...ops.filter((o) => o.kind === 'custom').map((o) => ({ t: o.txt, d: false })),
  ];
  const top = f.plan?.top;
  return {
    day: d, hasPlan: !!pd, phase: pd?.ph ?? -1, mode: pd?.md ?? 'home',
    tasks: (pd?.t ?? []).map((t) => ({ ...t, d: dn(t.id) })), meals, workout: pd?.w ?? null, woDone: dn('wo'),
    water: Math.max(0, Math.min(40, water)), waterGoal: top?.wg ?? WATER_GOAL, eat: Math.round(eat), protein: Math.round(protein),
    extras: extras.map(({ n, k }) => ({ n, k })), customs,
    goalKcal: top?.tg ?? Math.round(num(f.data.tgt, 1000, 4000, 1850)), goalProtein: top?.pt ?? 120, streak: top?.sk ?? 0, best: top?.best ?? 0,
    syncedAt: f.syncedAt, pending: ops.length,
  };
}

export interface WeightPoint { day: string; w: number | null; k: number | null }

/** Weight and waist by day (valid ranges only), oldest first, including not-yet-applied ops. */
export async function bodySeries(env: Env): Promise<{ points: WeightPoint[]; target: number; start: string }> {
  const f = await loadFit(env);
  const by = new Map<string, WeightPoint>();
  for (const [d, l] of Object.entries(rec(f?.data.log))) {
    if (!day(d)) continue;
    const w = Number(rec(l).w), k = Number(rec(l).k);
    by.set(d, { day: d, w: w >= 30 && w <= 200 ? w : null, k: k >= 40 && k <= 200 ? k : null });
  }
  for (const o of await pendingOps(env)) {
    if (o.kind !== 'weight' && o.kind !== 'waist') continue;
    const p = by.get(o.day) ?? { day: o.day, w: null, k: null };
    if (o.kind === 'weight') p.w = o.val; else p.k = o.val;
    by.set(o.day, p);
  }
  const points = [...by.values()].filter((p) => p.w !== null || p.k !== null).sort((a, b) => (a.day < b.day ? -1 : 1));
  return { points, target: f?.plan?.top.tw ?? Math.round(num(f?.data.tw, 0, 200)), start: f?.plan?.top.st ?? String(f?.data.start ?? '') };
}
