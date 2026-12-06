// Phase 16: the few things KIRA may log into the fitness plan. Every one is a plain add (L3), queued as an op for the app to apply.
// There is no delete here on purpose: removing or editing entries is done in the fitness app itself.
import type { Env } from '../types.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { istParts } from '../friday/schedule.ts';
import { clip, logMetric } from '../life/store.ts';
import { getSetting, setSetting } from '../db.ts';
import { hhmm, fmtSlot, fmtSlot24 } from '../life/logic.ts';
import { bodySeries, dayView, queueOp, type OpKind } from './store.ts';

const today = (now: number) => istParts(now).day;

async function put(env: Env, op: { kind: OpKind; val?: number; p?: number; txt?: string }, now: number): Promise<void> {
  if (!(await queueOp(env, { ...op, day: today(now) }, now))) throw new ToolRefusal('Bahut saari entries app mein judna baaki hain. Phone par /fitness/ kholo, fir dobara bolo.');
}
const needNum = (v: unknown, a: number, b: number, what: string): number => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n < a || n > b) throw new ToolRefusal(`${what} ${a} se ${b} ke beech ka number hona chahiye.`);
  return n;
};
const linkNote = async (env: Env, d: string) => ((await dayView(env, d)) ? '' : '\n(App abhi juda nahi hai: /fitness/ kholte hi ye entry jud jayegi.)');

export async function logWater(env: Env, glasses: unknown, now = Date.now()): Promise<string> {
  const n = Math.round(needNum(glasses ?? 1, -12, 20, 'Glass'));
  if (!n) throw new ToolRefusal('0 glass ka kya likhoon? Sahi number batao.');
  const d = today(now), cur = await dayView(env, d);
  if (cur && cur.water + n > 40) throw new ToolRefusal('Itna paani? Din ka 40 glass se zyada nahi likh sakti.');
  if (cur && cur.water + n < 0) throw new ToolRefusal(`Aaj sirf ${cur.water} glass likha hai, itna kam nahi ho sakta.`);
  await put(env, { kind: 'water', val: n }, now);
  const v = await dayView(env, d);
  return `💧 ${n > 0 ? '+' : ''}${n} glass. Aaj ${v ? `${v.water}/${v.waterGoal}` : 'note ho gaya'}.${await linkNote(env, d)}`;
}

export async function logWeight(env: Env, kg: unknown, waist?: unknown, now = Date.now()): Promise<string> {
  const w = Math.round(needNum(kg, 30, 200, 'Weight (kg)') * 10) / 10;
  const k = waist === undefined || waist === null || waist === '' ? null : Math.round(needNum(waist, 40, 200, 'Kamar (cm)') * 10) / 10;
  const before = (await bodySeries(env)).points.filter((p) => p.w !== null).pop();
  await put(env, { kind: 'weight', val: w }, now);
  if (k !== null) await put(env, { kind: 'waist', val: k }, now);
  // Same number also goes to the organizer's metrics, so /metric weight and the weekly insights keep working.
  await logMetric(env, { name: 'weight', value: w, unit: 'kg' }, now).catch((e) => console.error('weight metric failed', String(e).slice(0, 120)));
  const diff = before && before.day !== today(now) ? ` (pichhli baar ${before.w} kg, ${w - before.w! > 0 ? '+' : w - before.w! < 0 ? '−' : ''}${Math.abs(Math.round((w - before.w!) * 10) / 10)} kg)` : '';
  return `⚖️ Weight ${w} kg note ho gaya${k !== null ? `, kamar ${k} cm` : ''}${diff}.${await linkNote(env, today(now))}`;
}

export async function markTask(env: Env, query: unknown, now = Date.now()): Promise<string> {
  const q = clip(query, 60).toLowerCase();
  if (!q) throw new ToolRefusal('Kaun sa kaam? id (jaise wa) ya naam ka koi shabd batao.');
  const d = today(now), v = await dayView(env, d);
  if (!v) throw new ToolRefusal('Fitness app abhi juda nahi hai. Phone par /fitness/ ek baar kholo.');
  if (!v.hasPlan) throw new ToolRefusal('Aaj ka plan sync nahi hua. Phone par /fitness/ ek baar kholo.');
  const all = [...v.tasks.map((t) => ({ id: t.id, t: t.t, d: t.d })), ...v.meals.map((m) => ({ id: m.id, t: `${m.t} ${m.x}`, d: m.d }))];
  const exact = all.filter((x) => x.id.toLowerCase() === q);
  const hits = exact.length ? exact : all.filter((x) => x.t.toLowerCase().includes(q));
  if (!hits.length) throw new ToolRefusal(`"${q}" naam ka koi kaam nahi mila. /fit se aaj ki list dekho.`);
  const open = hits.filter((x) => !x.d);
  if (!open.length) return `✓ "${hits[0].t.slice(0, 50)}" pehle se ho chuka hai.`;
  if (open.length > 1) throw new ToolRefusal('Kaun sa? ' + open.slice(0, 5).map((x) => `[${x.id}] ${x.t.slice(0, 40)}`).join(' | ') + ' - id likho.');
  await put(env, { kind: 'task', txt: open[0].id }, now);
  const nv = await dayView(env, d);
  const done = nv ? nv.tasks.filter((t) => t.d).length : 0;
  return `✅ Ho gaya: ${open[0].t.slice(0, 60)}${nv ? ` (${done}/${nv.tasks.length} kaam)` : ''}`;
}

export async function logFood(env: Env, name: unknown, kcal: unknown, protein?: unknown, now = Date.now()): Promise<string> {
  const n = clip(name, 50) || 'khana';
  const k = Math.round(needNum(kcal, 1, 5000, 'Kcal'));
  const p = protein === undefined || protein === null || protein === '' ? 0 : Math.round(needNum(protein, 0, 500, 'Protein (g)'));
  await put(env, { kind: 'food', val: k, p, txt: n }, now);
  const d = today(now), v = await dayView(env, d);
  return `🍽 ${n}: ${k} kcal${p ? `, ${p} g protein` : ''} jod diya.${v ? ` Aaj ${v.eat}/${v.goalKcal} kcal.` : ''}${await linkNote(env, d)}`;
}

export async function addCustom(env: Env, text: unknown, now = Date.now()): Promise<string> {
  const t = clip(text, 100);
  if (t.length < 2) throw new ToolRefusal('Kaam ka naam likho.');
  await put(env, { kind: 'custom', txt: t }, now);
  return `➕ Fitness list mein jod diya: ${t}${await linkNote(env, today(now))}`;
}

/** Evening nudge time: off, or HH:MM between 17:00 and 22:00 IST. */
export async function nudgeSetting(env: Env): Promise<number | null> {
  const v = await getSetting(env, 'pref_fit_nudge');
  if (v === 'off') return null;
  return (v ? hhmm(v) : null) ?? 19 * 60 + 30;
}
export async function setNudge(env: Env, arg: string): Promise<string> {
  const a = arg.trim().toLowerCase();
  if (!a) { const s = await nudgeSetting(env); return s === null ? 'Shaam ka fitness nudge band hai. Chalu: /fitnudge 7:30pm' : `Shaam ka fitness nudge ${fmtSlot(s)} IST par aata hai (sirf jab kaam baaki hon). Band: /fitnudge off`; }
  if (a === 'off') { await setSetting(env, 'pref_fit_nudge', 'off'); return 'Shaam ka fitness nudge band.'; }
  const m = hhmm(a);
  if (m === null || m < 17 * 60 || m > 22 * 60) throw new ToolRefusal('Samay 5:00 PM se 10:00 PM ke beech likho, jaise /fitnudge 7:30pm');
  await setSetting(env, 'pref_fit_nudge', fmtSlot24(m));
  return `Theek hai, roz ${fmtSlot(m)} IST par fitness nudge (sirf jab kaam baaki hon).`;
}
