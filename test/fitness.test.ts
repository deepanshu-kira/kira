// Phase 16: Fitness inside KIRA. Real schema.sql on node:sqlite. The browser app is the only writer of the plan state;
// KIRA's own logs are ops the app applies later, so every check below covers both "before the app applied it" and "after".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { istParts } from '../src/friday/schedule.ts';
import { ackOps, bodySeries, cleanPlan, dayView, loadFit, pendingOps, restoreFit, saveFit, WATER_GOAL } from '../src/fitness/store.ts';
import { fitCommand } from '../src/fitness/commands.ts';
import { fitMorningLines, fitNightLines } from '../src/fitness/digest.ts';
import { fitTick } from '../src/fitness/tick.ts';
import { buildBackup, restoreBackup } from '../src/app/backup.ts';
import { executeTool } from '../src/tools/exec.ts';
import { getTool } from '../src/tools/registry.ts';
import { agentTools, routeAgent } from '../src/brain/router.ts';
import { setSetting } from '../src/db.ts';
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';
import { quickIntent } from '../src/brain/intents.ts';
import { dashCommand } from '../src/app/cmd.ts';
import { READ_COMMANDS, WRITE_COMMANDS } from '../src/tools/team.ts';

const NOW = Date.UTC(2026, 11, 3, 14, 5); // 19:35 IST on 2026-12-03
const DAY = istParts(NOW).day;
const planFor = (day: string) => ({
  days: {
    [day]: {
      ph: 1, md: 'home', pc: 40,
      t: [{ id: 'wa', t: '🌅 सुबह तेज़ वॉक 30 मिनट' }, { id: 'wo', t: '🏋️ आज का वर्कआउट' }, { id: 'pr', t: '🥚 प्रोटीन पूरा करो' }, { id: 'wp', t: '🚶 शाम की वॉक' }],
      m: [{ id: 'm1', t: 'नाश्ता', x: '2 अंडे + 2 रोटी', k: 450, p: 25 }, { id: 'm2', t: 'लंच', x: 'दाल चावल सब्ज़ी', k: 600, p: 22 }],
      w: { k: 'B', t: 'B: फ़ैट-बर्न सर्किट', kc: 210, it: [{ id: 'e1', n: 'Squat', s: 3 }, { id: 'e2', n: 'Plank', s: 3 }] },
    },
  },
  hist: { [day]: { pc: 40, e: 450, b: 100, wa: 3 } },
  top: { tg: 1850, pt: 120, tw: 70, wt: 74, sk: 4, best: 6, gn: 'Fat loss', gd: '2027-01-15', st: '2026-10-03', wg: 12 },
});
const state = (extra: Record<string, unknown> = {}, u = 1000) => JSON.stringify({ u, done: { [DAY]: { m1: true } }, water: { [DAY]: 3 }, log: { '2026-11-20': { k: '98', w: '74.0' } }, extra: {}, custom: {}, ...extra });
const fresh = async (withState = true) => {
  const { D1, db } = makeDb();
  const env = makeEnv(D1);
  if (withState) assert.deepEqual(await saveFit(env, { d: state(), u: 1000, plan: planFor(DAY) }, NOW), { ok: true, u: 1000 });
  return { env, db };
};

test('fitness store: validates, last change wins, clamps the plan export', async () => {
  const { env } = await fresh(false);
  assert.equal((await saveFit(env, { d: 'not json', u: 1 })).ok, false);
  assert.equal((await saveFit(env, { d: '[1]', u: 1 })).ok, false);
  assert.equal((await saveFit(env, { d: 'x'.repeat(200_001), u: 1 })).ok, false);
  assert.equal((await saveFit(env, { d: state(), u: 2000, plan: planFor(DAY) }, NOW)).ok, true);
  const old = await saveFit(env, { d: state({ water: {} }), u: 1500 }, NOW);
  assert.deepEqual(old, { ok: false, status: 409, error: 'server par naya data hai', u: 2000 });
  assert.equal((await loadFit(env))!.u, 2000);
  const p = cleanPlan({ days: { [DAY]: { pc: 900, t: [{ id: 'bad id!', t: 'x' }, { id: 'ok', t: 'y'.repeat(500) }], m: [], w: null }, 'junk': {} }, top: { tg: 99999, wt: 5 } })!;
  assert.equal(p.days[DAY].pc, 100);
  assert.equal(p.days[DAY].t.length, 1);
  assert.equal(p.days[DAY].t[0].t.length <= 120, true);
  assert.equal(Object.keys(p.days).length, 1);
  assert.equal(p.top.tg, 4000);
  assert.equal(cleanPlan('nope'), null);
  // an export without a plan keeps the old plan (a damaged push must not wipe it)
  await saveFit(env, { d: state(), u: 2100 }, NOW);
  await saveFit(env, { d: state(), u: 2200, plan: planFor(DAY) }, NOW);
  await saveFit(env, { d: state(), u: 2300 }, NOW);
  assert.equal((await loadFit(env))!.plan!.days[DAY].t.length, 4);
});

test('fitness: ops show at once, then the app applies and acknowledges them', async () => {
  const { env } = await fresh();
  const a = await dayView(env, DAY);
  assert.equal(a!.water, 3);
  assert.equal(a!.eat, 450);
  assert.equal(a!.tasks.filter((t) => t.d).length, 0);
  await fitCommand(env, '/water 2', NOW);
  await fitCommand(env, '/ate 300 paneer wrap p20', NOW);
  await fitCommand(env, '/fdone wa', NOW);
  const b = await dayView(env, DAY);
  assert.equal(b!.water, 5);
  assert.equal(b!.eat, 750);
  assert.equal(b!.protein, 45);
  assert.equal(b!.tasks.find((t) => t.id === 'wa')!.d, true);
  const ops = await pendingOps(env);
  assert.equal(ops.length, 3);
  assert.equal(await ackOps(env, ops.map((o) => o.id)), 3);
  assert.equal((await pendingOps(env)).length, 0);
  assert.equal(await ackOps(env, [999, 'x', -1]), 0);
  // after the app applied them it pushes its new state; nothing is counted twice
  await saveFit(env, { d: state({ water: { [DAY]: 5 }, done: { [DAY]: { m1: true, wa: true } }, extra: { [DAY]: [{ n: 'paneer wrap', k: 300, p: 20 }] } }, 3000), u: 3000, plan: planFor(DAY) }, NOW);
  const c = await dayView(env, DAY);
  assert.deepEqual([c!.water, c!.eat, c!.protein, c!.pending], [5, 750, 45, 0]);
});

test('fitness commands: answers, refusals and not-linked behaviour', async () => {
  const none = await fresh(false);
  assert.match((await fitCommand(none.env, '/fit', NOW))!, /juda nahi/);
  assert.match((await fitCommand(none.env, '/water 2', NOW))!, /note ho gaya|jud jayegi/); // queued for when the app connects
  assert.equal(await fitCommand(none.env, '/start', NOW), null);
  assert.equal(await fitCommand(none.env, 'hello', NOW), null);

  const { env, db } = await fresh();
  const today = (await fitCommand(env, '/fit', NOW))!;
  assert.match(today, /Kaam 0\/4/);
  assert.match(today, /\[wa\]/);
  assert.match(today, /streak 4/i);
  assert.match((await fitCommand(env, '/workout', NOW))!, /Squat x3/);
  assert.match((await fitCommand(env, '/meals', NOW))!, /✓ \[m1\]/);
  assert.match((await fitCommand(env, '/water', NOW))!, /\+1 glass.*4\/12/);
  assert.match((await fitCommand(env, '/water 50', NOW))!, /-?12 se 20|ke beech/);
  assert.match((await fitCommand(env, '/water -9', NOW))!, /itna kam nahi/);
  assert.match((await fitCommand(env, '/weight 73.2 kamar 96', NOW))!, /73\.2 kg.*kamar 96.*74 kg/);
  assert.match((await fitCommand(env, '/weight 12', NOW))!, /30 se 200/);
  assert.match((await fitCommand(env, '/weight', NOW))!, /Aise likho/);
  const m = db.prepare("SELECT value FROM metrics WHERE name='weight'").get() as any;
  assert.equal(m.value, 73.2); // mirrored to the organizer's metrics
  assert.match((await fitCommand(env, '/fdone walk', NOW))!, /Ho gaya|wa|Kaun sa/i);
  assert.match((await fitCommand(env, '/fdone ghoda', NOW))!, /nahi mila/);
  assert.match((await fitCommand(env, '/fdone m1', NOW))!, /pehle se ho chuka/);
  assert.match((await fitCommand(env, '/ate abc', NOW))!, /Aise likho/);
  assert.match((await fitCommand(env, '/ate 99999 pizza', NOW))!, /1 se 5000/);
  assert.match((await fitCommand(env, '/ftask dumbbell nikalo', NOW))!, /jod diya/);
  assert.match((await fitCommand(env, '/fit week', NOW))!, /40%/);
  assert.match((await fitCommand(env, '/fit progress', NOW))!, /Weight: 74 kg.*73\.2 kg/s);
  assert.match((await fitCommand(env, '/fit link', NOW))!, /https:\/\/k\.test\/fitness\//);
  assert.match((await fitCommand(env, '/fit help', NOW))!, /\/fitnudge/);
  assert.match((await fitCommand(env, '/fitnudge 21:00', NOW))!, /9:00 PM/);
  assert.match((await fitCommand(env, '/fitnudge 10:00', NOW))!, /5:00 PM se 10:00 PM/);
  assert.match((await fitCommand(env, '/fitnudge off', NOW))!, /band/);
  const t2 = await dayView(env, DAY);
  assert.equal(t2!.customs.some((c) => c.t === 'dumbbell nikalo'), true);
  assert.equal(WATER_GOAL, 12);
});

test('fitness: ambiguous /fdone asks which one, and the queue is capped', async () => {
  const { env } = await fresh();
  assert.match((await fitCommand(env, '/fdone वॉक', NOW))!, /Kaun sa\?/); // two walk tasks
  for (let i = 0; i < 150; i++) await fitCommand(env, '/ate 1 chana', NOW);
  assert.match((await fitCommand(env, '/ate 1 chana', NOW))!, /Bahut saari entries/);
});

test('fitness: body series merges app log and pending ops', async () => {
  const { env } = await fresh();
  await fitCommand(env, '/weight 72.5', NOW);
  const s = await bodySeries(env);
  assert.deepEqual(s.points.map((p) => [p.day, p.w, p.k]), [['2026-11-20', 74, 98], [DAY, 72.5, null]]);
  assert.equal(s.target, 70);
});

test('fitness briefs and nudge: silent when not linked, plain text when linked, nudge once', async () => {
  const none = await fresh(false);
  assert.equal(await fitMorningLines(none.env, NOW), '');
  assert.equal(await fitNightLines(none.env, NOW), '');
  assert.equal(await fitTick(none.env, NOW), false);

  const { env, db } = await fresh();
  const am = await fitMorningLines(env, NOW);
  assert.match(am, /B: फ़ैट-बर्न सर्किट/);
  assert.match(am, /1850 kcal/);
  assert.match(await fitNightLines(env, NOW), /✅ 0\/4 kaam/);
  // not synced for 4+ days: one honest line instead of a stale plan
  assert.match(await fitMorningLines(env, NOW + 4 * 86_400_000), /sync nahi hua/);
  assert.equal(await fitNightLines(env, NOW + 4 * 86_400_000), '');

  const sf = stubFetch({});
  try {
    assert.equal(await fitTick(env, Date.UTC(2026, 11, 3, 9, 0)), false); // 14:30 IST: outside the window, no work
    assert.equal(await fitTick(env, Date.UTC(2026, 11, 3, 12, 0)), false); // 17:30 IST: before the 19:30 slot
    assert.equal(await fitTick(env, NOW), true);
    assert.equal(await fitTick(env, NOW + 60_000), false); // claimed, never twice
    const held = (db.prepare("SELECT COUNT(*) c FROM held WHERE kind='fitness'").get() as any).c;
    assert.equal(sf.sent.length + held, 1);
    assert.match(sf.sent[0]?.text ?? 'held', /Baaki|held/);
  } finally { sf.restore(); }
  // all tasks done: no nudge
  const { env: e2 } = await fresh();
  await saveFit(e2, { d: state({ done: { [DAY]: { wa: true, wo: true, pr: true, wp: true } } }, 5000), u: 5000, plan: planFor(DAY) }, NOW);
  const sf2 = stubFetch({});
  try { assert.equal(await fitTick(e2, NOW), false); assert.equal(sf2.sent.length, 0); } finally { sf2.restore(); }
});

test('fitness tools: registered, routed to Life, locked-phone policy', async () => {
  for (const n of ['fit_today', 'fit_workout', 'fit_meals', 'fit_week', 'fit_progress', 'fit_log_water', 'fit_log_weight', 'fit_task_done', 'fit_log_food', 'fit_task_add']) {
    const t = getTool(n);
    assert.ok(t, n);
    assert.equal(t!.level === 'L0' || t!.level === 'L3', true, `${n} must be a read or a plain add`);
    assert.ok(agentTools('life').has(n), `${n} reachable by the life agent`);
  }
  assert.equal(routeAgent('aaj ka workout kya hai'), 'life');
  assert.equal(routeAgent('मेरी कसरत का प्लान बताओ'), 'life');
  assert.ok(agentTools('general').has('fit_log_water'));
  assert.equal(agentTools('general').has('fit_task_add'), false);

  const { env } = await fresh();
  const real = istParts(Date.now()).day; // tools use the real clock, so the plan must be for the real today
  await saveFit(env, { d: state({ done: {}, water: {} }, 2000), u: 2000, plan: planFor(real) });
  await setSetting(env, 'voice_open', '0'); // open-voice mode is ON by default; the strict lock policy is what is checked here
  const w = await executeTool(env, 'fit_log_water', { glasses: 2 }, 'ai', { locked: true });
  assert.equal(w.ok, true);
  const r = await executeTool(env, 'fit_today', {}, 'ai', { locked: true });
  assert.equal(r.ok, false); // reading health data waits for unlock
  const open = await executeTool(env, 'fit_today', {}, 'ai');
  assert.equal(open.ok, true);
  assert.match(open.text, /Paani \d+\/12/);
  const bad = await executeTool(env, 'fit_log_weight', { kg: 5 }, 'ai');
  assert.match(bad.text, /30 se 200/);
  const missing = await executeTool(env, 'fit_log_food', { name: 'roti' }, 'ai');
  assert.equal(missing.ok, false);
});

test('fitness backup: state round-trips and never overwrites newer data', async () => {
  const { env } = await fresh();
  const b = await buildBackup(env) as any;
  assert.equal(typeof b.fitness.d, 'string');
  const other = await fresh(false);
  assert.match(await restoreBackup(other.env, JSON.parse(JSON.stringify(b))), /Fitness data bhi wapas aaya/);
  assert.equal((await loadFit(other.env))!.u, 1000);
  assert.doesNotMatch(await restoreBackup(env, JSON.parse(JSON.stringify(b))), /Fitness data/); // same u: not newer
  await saveFit(env, { d: state({}, 9000), u: 9000, plan: planFor(DAY) }, NOW);
  await restoreBackup(env, JSON.parse(JSON.stringify(b)));
  assert.equal((await loadFit(env))!.u, 9000);
  assert.equal(await restoreFit(env, 'oops', 1), false);
});

test('fitness by voice: quick intents, dashboard runner and run_command', async () => {
  const cmd = (s: string) => quickIntent(s);
  assert.deepEqual(cmd('2 glass paani piya'), { kind: 'cmd', text: '/water 2' });
  assert.deepEqual(cmd('paani piya'), { kind: 'cmd', text: '/water 1' });
  assert.deepEqual(cmd('teen glass paani'), { kind: 'cmd', text: '/water 3' });
  assert.deepEqual(cmd('mera weight 73.5 hai'), { kind: 'cmd', text: '/weight 73.5' });
  assert.deepEqual(cmd('aaj ka workout kya hai'), { kind: 'cmd', text: '/workout' });
  assert.deepEqual(cmd('meal plan'), { kind: 'cmd', text: '/meals' });
  assert.deepEqual(cmd('fitness plan'), { kind: 'cmd', text: '/fit' });
  // the organizer keeps its own phrases
  for (const s of ['water 2 L', 'mera weight loss plan banao', '50 glass paani']) assert.equal(cmd(s), null, s);
  // spending phrases are the organizer's too: since v3.3 they are saved as an organizer entry directly (no AI call), never as a fitness command
  for (const s of ['kharcha 200 chai', 'diet pe 500 kharcha']) assert.equal(cmd(s)?.kind, 'quick', s);

  const { env } = await fresh();
  const w = await dashCommand(env, '/water 2');
  assert.match(w!.text, /💧 \+2 glass/);
  assert.match((await dashCommand(env, '/fit help'))!.text, /fitnudge/);
  assert.match((await dashCommand(env, '/help'))!.text, /FITNESS/);
  assert.equal(READ_COMMANDS.has('/fit') && READ_COMMANDS.has('/workout') && !READ_COMMANDS.has('/water'), true);
  assert.equal(WRITE_COMMANDS.has('/water') && WRITE_COMMANDS.has('/weight') && WRITE_COMMANDS.has('/fdone'), true);
  const read = await executeTool(env, 'run_command', { command: '/workout' }, 'ai', { readOnly: true });
  assert.equal(read.ok, true);
  const write = await executeTool(env, 'run_command', { command: '/water', args: '1' }, 'ai', { readOnly: true });
  assert.match(write.text, /sirf padhne/); // an unattended automation can never log
});

test('fitness routes: token required, never while locked, push/pull/ack round trip, 409 and size limits', async () => {
  const { env } = await fresh(false);
  const token = (await redeemPairCode(env, await createPairCode(env), 'test'))!;
  const h = { authorization: `Bearer ${token}` };
  const req = (path: string, init: RequestInit = {}) => appRoutes.request(path, { ...init, headers: { ...h, ...(init.headers as object) } }, env);
  const put = (body: unknown) => req('/fitness/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  assert.equal((await appRoutes.request('/fitness/state', {}, env)).status, 401);
  assert.equal((await appRoutes.request('/fitness/state', { method: 'PUT', body: '{}' }, env)).status, 401);
  assert.equal((await appRoutes.request('/fitness/summary', {}, env)).status, 401);
  assert.equal((await req('/fitness/state?locked=1')).status, 403);
  assert.equal((await req('/fitness/summary?locked=1')).status, 403);

  const empty: any = await (await req('/fitness/state')).json();
  assert.deepEqual([empty.exists, empty.u, empty.ops], [false, 0, []]);

  assert.equal((await put({ d: state({}, 4000), u: 4000, plan: planFor(DAY) })).status, 200);
  const got: any = await (await req('/fitness/state')).json();
  assert.equal(got.exists, true);
  assert.equal(got.u, 4000);
  assert.equal(JSON.parse(got.d).water[DAY], 3);

  assert.equal((await put({ d: state({}, 3000), u: 3000 })).status, 409);       // older than the server's copy
  assert.equal((await put({ d: 'nope', u: 5000 })).status, 400);
  assert.equal((await req('/fitness/state', { method: 'PUT', body: 'not json' })).status, 400);
  assert.equal((await req('/fitness/state', { method: 'PUT', body: 'x'.repeat(450_001) })).status, 413);

  await fitCommand(env, '/water 3');                                              // KIRA logs for today (real clock)
  const withOps: any = await (await req('/fitness/state')).json();
  assert.equal(withOps.ops.length, 1);
  assert.equal(withOps.ops[0].kind, 'water');
  const ack: any = await (await req('/fitness/ops/ack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [withOps.ops[0].id, 'x'] }) })).json();
  assert.equal(ack.acked, 1);
  assert.equal(((await (await req('/fitness/state')).json()) as any).ops.length, 0);
  assert.equal((await req('/fitness/ops/ack', { method: 'POST', body: 'garbage' })).status, 200); // junk body acks nothing, never throws

  const sum: any = await (await req('/fitness/summary')).json();
  assert.match(sum.text, /Fitness/);
});

test('fitness dashboard API: everything the commands do, without Telegram', async () => {
  const { env } = await fresh(false);
  const token = (await redeemPairCode(env, await createPairCode(env), 'test'))!;
  const call = (path: string, body?: unknown) => appRoutes.request(path, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  const real = istParts(Date.now()).day;
  assert.equal((await appRoutes.request('/fitness/today', {}, env)).status, 401);
  assert.equal((await appRoutes.request('/fitness/log', { method: 'POST', body: '{}' }, env)).status, 401);
  assert.equal((await call('/fitness/today?locked=1')).status, 403);
  const none: any = await (await call('/fitness/today')).json();
  assert.deepEqual([none.linked, none.view, none.nudge], [false, null, '7:30 PM']);

  await saveFit(env, { d: state({ done: {}, water: {} }, 2000), u: 2000, plan: planFor(real) });
  const t0: any = await (await call('/fitness/today')).json();
  assert.equal(t0.linked, true);
  assert.equal(t0.view.hasPlan, true);
  assert.equal(t0.view.tasks.length, 4);

  const ok = async (b: unknown) => ((await call('/fitness/log', b)) as Response);
  assert.match(((await (await ok({ kind: 'water', glasses: 2 })).json()) as any).text, /\+2 glass/);
  assert.match(((await (await ok({ kind: 'task', task: 'wa' })).json()) as any).text, /Ho gaya/);
  assert.match(((await (await ok({ kind: 'food', name: 'paneer wrap', kcal: 300, protein: 20 })).json()) as any).text, /300 kcal/);
  assert.match(((await (await ok({ kind: 'weight', kg: '73.2', waist: '96' })).json()) as any).text, /73\.2 kg/);
  assert.match(((await (await ok({ kind: 'custom', text: 'dumbbell nikalo' })).json()) as any).text, /jod diya/);
  const t1: any = await (await call('/fitness/today')).json();
  assert.deepEqual([t1.view.water, t1.view.eat === 300, t1.view.tasks.find((t: any) => t.id === 'wa').d, t1.view.customs.length, t1.view.pending], [2, true, true, 1, 6]);

  const bad = await ok({ kind: 'weight', kg: 5 });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as any).error, /30 se 200/);
  assert.equal((await ok({ kind: 'nope' })).status, 400);
  assert.equal((await ok({ kind: 'food', name: 'x' })).status, 400);
  assert.equal((await ok({ kind: 'task', task: 'ghoda' })).status, 400);

  assert.match(((await (await call('/fitness/report?kind=week')).json()) as any).text, /7 din|sync nahi/);
  assert.match(((await (await call('/fitness/report?kind=progress')).json()) as any).text, /Weight/);
  assert.equal((await call('/fitness/report?kind=x')).status, 400);
  assert.match(((await (await call('/fitness/nudge', { value: '8:15 PM' })).json()) as any).text, /8:15 PM/);
  assert.equal(((await (await call('/fitness/today')).json()) as any).nudge, '8:15 PM');
  assert.equal((await call('/fitness/nudge', { value: '09:00' })).status, 400);
  assert.match(((await (await call('/fitness/nudge', { value: 'off' })).json()) as any).text, /band/);
  assert.equal(((await (await call('/fitness/today')).json()) as any).nudge, 'off');
});
