import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istParts, parseHHMM, fmtHHMM, inQuiet, isMarketOpen, isTradingDay, pickDueJob, effectiveSlot, isMailTick, JOBS, missingHolidayYear } from '../src/friday/schedule.ts';

// Mon 2026-12-07 08:30 IST == 03:00 UTC
const at = (day: string, hh: number, mm: number) => Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
const none = new Set<string>();

test('istParts: IST day/weekday/minutes, across the UTC date boundary', () => {
  const p = istParts(at('2026-12-07', 8, 30));
  assert.deepEqual(p, { day: '2026-12-07', dow: 1, min: 510 });
  const late = istParts(Date.parse('2026-12-07T19:00:00Z')); // 00:30 IST next day
  assert.deepEqual(late, { day: '2026-12-08', dow: 2, min: 30 });
});

test('parseHHMM / fmtHHMM', () => {
  assert.equal(parseHHMM('08:30'), 510); assert.equal(parseHHMM('8:05'), 485); assert.equal(parseHHMM('23:59'), 1439);
  for (const bad of ['24:00', '12:60', 'abc', '', '8', '08-30']) assert.equal(parseHHMM(bad), null, bad);
  assert.equal(fmtHHMM(510), '08:30');
});

test('quiet hours wrap past midnight; off and equal bounds mean never', () => {
  const s = 23 * 60, e = 7 * 60;
  assert.equal(inQuiet(23 * 60, s, e), true); assert.equal(inQuiet(2 * 60, s, e), true);
  assert.equal(inQuiet(7 * 60, s, e), false); assert.equal(inQuiet(12 * 60, s, e), false); assert.equal(inQuiet(22 * 60 + 59, s, e), false);
  assert.equal(inQuiet(13 * 60, 13 * 60, 14 * 60), true); assert.equal(inQuiet(14 * 60, 13 * 60, 14 * 60), false); // same-day window
  assert.equal(inQuiet(60, null, null), false); assert.equal(inQuiet(60, 300, 300), false);
});

test('market hours: Mon-Fri 09:15-15:30, never on weekend or holiday', () => {
  const hol = new Set(['2026-12-25']);
  assert.equal(isMarketOpen(istParts(at('2026-12-07', 9, 14)), none), false);
  assert.equal(isMarketOpen(istParts(at('2026-12-07', 9, 15)), none), true);
  assert.equal(isMarketOpen(istParts(at('2026-12-07', 15, 30)), none), true);
  assert.equal(isMarketOpen(istParts(at('2026-12-07', 15, 31)), none), false);
  assert.equal(isMarketOpen(istParts(at('2026-12-05', 11, 0)), none), false); // Saturday
  assert.equal(isMarketOpen(istParts(at('2026-12-25', 11, 0)), hol), false);  // Friday holiday
  assert.equal(isTradingDay(istParts(at('2026-12-25', 11, 0)), hol), false);
});

test('pickDueJob: slot, grace, once, trading-only, holiday, settings', () => {
  const YT = ['ytlab', 'ytidea']; // the YouTube idea jobs have their own tests (ytlab.test.ts); here they count as already done
  const p = (d: string, h: number, m: number) => istParts(at(d, h, m));
  const name = (x: ReturnType<typeof pickDueJob>) => x?.job.name ?? null;
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 29), none, {}, new Set(YT))), null);
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 30), none, {}, new Set(YT))), 'morning');
  assert.equal(name(pickDueJob(p('2026-12-07', 9, 5), none, {}, new Set(YT))), 'morning');     // late by 35 min: still runs
  assert.equal(name(pickDueJob(p('2026-12-07', 9, 9), none, {}, new Set(YT))), 'morning');
  assert.equal(name(pickDueJob(p('2026-12-07', 9, 11), none, {}, new Set(YT))), 'open');       // morning grace (40 min) is over, open is due
  assert.equal(name(pickDueJob(p('2026-12-07', 9, 11), none, {}, new Set([...YT, 'open']))), null); // already ran today: never twice
  assert.equal(name(pickDueJob(p('2026-12-07', 10, 1), none, {}, new Set(YT))), null);         // too late: skipped, not sent hours later
  // trading-only jobs skip weekends and holidays; morning and night do not
  assert.equal(name(pickDueJob(p('2026-12-05', 9, 10), none, {}, new Set(YT))), null);
  assert.equal(name(pickDueJob(p('2026-12-05', 8, 30), none, {}, new Set(YT))), 'morning');
  assert.equal(name(pickDueJob(p('2026-12-25', 15, 45), new Set(['2026-12-25']), {}, new Set(YT))), null);
  assert.equal(name(pickDueJob(p('2026-12-25', 21, 30), new Set(['2026-12-25']), {}, new Set(YT))), 'night');
  // settings: off, custom time
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 30), none, { job_morning: 'off' }, new Set(YT))), null);
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 30), none, { job_morning: '08:45' }, new Set(YT))), null);
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 45), none, { job_morning: '08:45' }, new Set(YT))), 'morning');
  assert.equal(name(pickDueJob(p('2026-12-07', 8, 30), none, { job_morning: 'garbage' }, new Set(YT))), 'morning'); // bad value -> default
  assert.equal(name(pickDueJob(p('2026-12-07', 3, 0), none, {}, new Set(YT))), 'housekeeping');
});

test('effectiveSlot and mail ticks', () => {
  assert.equal(effectiveSlot('off', 510), null); assert.equal(effectiveSlot(null, 510), 510); assert.equal(effectiveSlot('', 510), 510); assert.equal(effectiveSlot('09:00', 510), 540);
  assert.deepEqual([0, 5, 10, 15, 20, 25, 30].map(isMailTick), [true, false, false, true, false, false, true]);
  assert.ok(JOBS.every((j) => j.slot >= 0 && j.slot < 1440));
});

test('missingHolidayYear: current year until 30 Nov, next year from 1 Dec, never guesses', () => {
  const saved = ['2026-12-25'];
  assert.equal(missingHolidayYear(saved, '2026-11-30'), null);       // 2026 list is covered
  assert.equal(missingHolidayYear(saved, '2026-12-01'), 2027);       // need next year's list now
  assert.equal(missingHolidayYear([...saved, '2027-01-26'], '2026-12-15'), null);
  assert.equal(missingHolidayYear(saved, '2027-03-02'), 2027);       // new year, still no list
  assert.equal(missingHolidayYear([], '2026-06-01'), 2026);          // empty table
});
