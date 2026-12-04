// Offline sync (phone app -> Worker). Real schema.sql on SQLite. Real Cloudflare is NOT touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { setSetting } from '../src/db.ts';
import { syncOffline, ALREADY } from '../src/app/offline.ts';
import { parseQuickEntry } from '../src/life/logic.ts';

const at = (day: string, hh: number, mm: number) => Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
const count = (db: any, sql: string) => (db.prepare(sql).get() as any).n;

async function setup() {
  const { D1, db } = makeDb();
  const env = makeEnv(D1);
  await setSetting(env, 'quiet_start', 'off');
  return { env, db };
}

test('offline sync: expense and task are saved with the original day, a repeat is skipped', async () => {
  const { env, db } = await setup();
  const said = at('2026-12-03', 23, 50), synced = at('2026-12-05', 9, 0);
  const items = [
    { id: 'abc123def456', kind: 'say', text: 'kharcha 200 chai', ts: said },
    { id: 'zzz999yyy888', kind: 'say', text: 'task report bhejna kal', ts: said },
  ];
  const r1 = await syncOffline(env, items, synced);
  assert.equal(r1.every((x) => x.ok), true, JSON.stringify(r1));
  const e = db.prepare('SELECT day,amount FROM expenses').get() as any;
  assert.equal(e.day, '2026-12-03'); assert.equal(e.amount, 200);
  const t = db.prepare('SELECT due_day FROM tasks').get() as any;
  assert.equal(t.due_day, '2026-12-04'); // "kal" = the day after it was SAID, not after it was synced
  const r2 = await syncOffline(env, items, synced + 1000);
  assert.equal(r2.every((x) => x.ok && x.say === ALREADY), true);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM expenses'), 1);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM tasks'), 1);
});

test('offline sync: unknown text, pomodoro, bad id, bad kind, too old are refused without retry; non-array is ignored', async () => {
  const { env, db } = await setup();
  const now = at('2026-12-05', 9, 0);
  const r = await syncOffline(env, [
    { id: 'id0000001', kind: 'say', text: 'kuch bhi bakwaas', ts: now },
    { id: 'id0000002', kind: 'say', text: 'pomodoro 25', ts: now },
    { id: 'x', kind: 'say', text: 'kharcha 5 chai', ts: now },
    { id: 'id0000004', kind: 'delete', ts: now },
    { id: 'id0000005', kind: 'say', text: 'kharcha 5 chai', ts: now - 31 * 86_400_000 },
  ], now);
  assert.equal(r.length, 5);
  assert.equal(r.every((x) => !x.ok && !x.retry), true, JSON.stringify(r));
  assert.equal(count(db, 'SELECT COUNT(*) n FROM expenses'), 0);
  assert.deepEqual(await syncOffline(env, 'nope', now), []);
});

test('offline sync: a locked-phone entry may only add what chat allows on a locked phone', async () => {
  const { env, db } = await setup();
  const now = at('2026-12-05', 9, 0);
  const r = await syncOffline(env, [
    { id: 'lock000001', kind: 'say', text: 'kharcha 20 chai', ts: now, locked: true },
    { id: 'lock000002', kind: 'say', text: 'pomodoro 10', ts: now, locked: true },
  ], now);
  assert.equal(r[0].ok, true); assert.equal(r[1].ok, false);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM expenses'), 1);
});

test('offline sync: water and weight go through the fitness log', async () => {
  const { env, db } = await setup();
  const now = at('2026-12-05', 9, 0);
  const r = await syncOffline(env, [
    { id: 'wat000001', kind: 'water', n: 2, ts: now - 60_000 },
    { id: 'wgt000001', kind: 'weight', kg: 73.5, ts: now - 50_000 },
    { id: 'wgt000002', kind: 'weight', kg: 5, ts: now - 40_000 },
  ], now);
  assert.equal(r[0].ok, true, JSON.stringify(r)); assert.equal(r[1].ok, true, JSON.stringify(r)); assert.equal(r[2].ok, false);
  const ops = db.prepare("SELECT kind,val FROM fit_ops ORDER BY id").all() as any[];
  assert.deepEqual(ops.map((o) => o.kind), ['water', 'weight']);
});

test('offline sync: a server failure asks for a retry, and the retry saves it once', async () => {
  const { env, db } = await setup();
  const now = at('2026-12-05', 9, 0);
  const item = { id: 'retry00001', kind: 'say', text: 'kharcha 99 auto', ts: now - 1000 };
  const realPrepare = (env.DB as any).prepare.bind(env.DB);
  (env.DB as any).prepare = (sql: string) => { if (/INSERT INTO expenses/i.test(sql)) throw new Error('db down'); return realPrepare(sql); };
  const r1 = await syncOffline(env, [item], now);
  assert.equal(r1[0].ok, false); assert.equal(r1[0].retry, true);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM offline_seen'), 0); // claim released
  (env.DB as any).prepare = realPrepare;
  const r2 = await syncOffline(env, [item], now + 5000);
  assert.equal(r2[0].ok, true);
  const r3 = await syncOffline(env, [item], now + 9000);
  assert.equal(r3[0].say, ALREADY);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM expenses'), 1);
});

test('quick entry: asking to SEE tasks/notes/diary is not saved as a new entry; real entries still are', () => {
  for (const t of ['task dikhao', 'kaam batao', 'todo list', 'task kya hai', 'note dikhao', 'idea list', 'diary padho', 'habit dikhao', 'task show']) {
    assert.equal(parseQuickEntry(t), null, t);
  }
  assert.deepEqual(parseQuickEntry('task report kal'), { kind: 'task', title: 'report', due: 'kal' });
  assert.equal(parseQuickEntry('note kal doctor ko call karna')?.kind, 'note');
  assert.equal(parseQuickEntry('diary aaj accha din tha')?.kind, 'journal');
  assert.equal(parseQuickEntry('kharcha 200 chai')?.kind, 'expense');
  assert.equal(parseQuickEntry('habit water ho gaya')?.kind, 'habit');
});
