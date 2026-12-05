// v4.8 structured "Aaj" brief for the dashboard Home card. Real schema.sql on SQLite; calendar is skipped / faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv } from './helpers.ts';
import { todayBrief } from '../src/life/digest.ts';
import { addTask, completeTask } from '../src/life/store.ts';

const at = (day: string, h: number, m = 0) => Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`);
const NOW = at('2026-12-05', 10);

test('todayBrief: empty database gives empty lists, not errors', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1);
  const b = await todayBrief(env, NOW, false);
  assert.equal(b.day, '2026-12-05'); assert.equal(b.calendar.status, 'skipped');
  assert.deepEqual([b.reminders, b.tasks, b.habitsPending, b.birthdays], [[], [], [], []]);
  assert.equal(b.next, null); assert.equal(b.cardsDue, 0); assert.deepEqual(b.spend, { today: 0, month: 0, budget: 0 });
});

test('todayBrief: today / overdue / undated tasks, reminders with next one, habits, birthday, spend vs budget', async () => {
  const { D1, db } = makeDb(); const env = makeEnv(D1);
  db.prepare("INSERT INTO tasks(title,due_day,prio,tag,done,created_at) VALUES('Bijli ka bill','2026-12-03',2,'',0,?)").run(NOW); // addTask refuses past dates, so an old task is inserted directly
  await addTask(env, { title: 'Doctor ko call', due: '2026-12-05', prio: 1 }, NOW);
  await addTask(env, { title: 'Kal ka kaam', due: '2026-12-06' }, NOW);
  await addTask(env, { title: 'Kabhi kitaab padhna' }, NOW);
  const t = await D1.prepare('SELECT id FROM tasks WHERE title=?').bind('Doctor ko call').first<{ id: number }>();
  const tasks = (await todayBrief(env, NOW, false)).tasks;
  assert.deepEqual(tasks.map((x) => x.title), ['Bijli ka bill', 'Doctor ko call', 'Kabhi kitaab padhna'], 'future task is not on today card; undated goes last');
  assert.equal(tasks[0].overdue, true); assert.equal(tasks[1].overdue, false); assert.equal(tasks[1].urgent, true);
  await completeTask(env, t!.id, NOW);
  assert.equal((await todayBrief(env, NOW, false)).tasks.length, 2, 'done task disappears');

  db.prepare('INSERT INTO reminders(text,due_at,done,created_at) VALUES(?,?,0,?)').run('Chai peena', at('2026-12-05', 9), NOW);
  db.prepare('INSERT INTO reminders(text,due_at,done,created_at) VALUES(?,?,0,?)').run('Meeting', at('2026-12-05', 15), NOW);
  db.prepare('INSERT INTO reminders(text,due_at,done,created_at) VALUES(?,?,0,?)').run('Kal ka', at('2026-12-06', 9), NOW);
  const b = await todayBrief(env, NOW, false);
  assert.deepEqual(b.reminders.map((r) => [r.text, r.past]), [['Chai peena', true], ['Meeting', false]]);
  assert.equal(b.next?.text, 'Meeting');

  db.prepare("INSERT INTO habits(name,created_at) VALUES('paani',?)").run(NOW);
  db.prepare("INSERT INTO habits(name,created_at) VALUES('walk',?)").run(NOW);
  db.prepare("INSERT INTO habit_logs(habit_id,day) VALUES(1,'2026-12-05')").run();
  const h = await todayBrief(env, NOW, false);
  assert.deepEqual(h.habitsPending, ['walk']); assert.equal(h.habitsTotal, 2);

  db.prepare("INSERT INTO people(name,bday,created_at) VALUES('Mummy','12-06',?)").run(NOW);
  assert.deepEqual((await todayBrief(env, NOW, false)).birthdays.map((x) => [x.name, x.days]), [['Mummy', 1]]);

  db.prepare("INSERT INTO settings(key,value) VALUES('pref_monthly_budget','10000') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();
  db.prepare("INSERT INTO expenses(day,amount,category,note,ts) VALUES('2026-12-05',120,'chai','',?)").run(NOW);
  db.prepare("INSERT INTO expenses(day,amount,category,note,ts) VALUES('2026-12-01',500,'food','',?)").run(NOW);
  const s = (await todayBrief(env, NOW, false)).spend; assert.deepEqual(s, { today: 120, month: 620, budget: 10000 });
});

test('todayBrief: calendar not connected is a status, not a crash', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1);
  const b = await todayBrief(env, NOW, true);
  assert.ok(['off', 'error'].includes(b.calendar.status), b.calendar.status); assert.deepEqual(b.calendar.events, []);
});
