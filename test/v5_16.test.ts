import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { classifyMail, companyMatches, nextStatus, normCompany } from '../src/jobs/classify.ts';
import { alertMin, applyAll, cleanIncoming, jobKey, listJobs, jobCounts, setStatus, setStatusMany, upsertJobs, getJob } from '../src/jobs/store.ts';
import { followUps, mailReplies, newJobAlert } from '../src/jobs/tick.ts';
import { jobsCommand } from '../src/jobs/commands.ts';
import { recordShort, listShorts, streak, todaysShort } from '../src/shorts/store.ts';
import { dayOf, THEMES, DAYS, isDay, TRENDING_THEME } from '../src/shorts/plan.ts';
import { triggerShort } from '../src/shorts/dispatch.ts';
import { shortsTick } from '../src/shorts/tick.ts';
import { shortsCommand } from '../src/shorts/commands.ts';
import { setSetting, getSetting } from '../src/db.ts';
import { addIdea, cleanIdea, dropIdea, listIdeas, nextIdea, MAX_QUEUED } from '../src/shorts/ideas.ts';

const J = (o: Record<string, unknown> = {}) => ({ title: 'Backend Engineer', company: 'Acme Technologies Pvt Ltd', location: 'Noida', apply_link: 'https://example.com/apply/1', match_pct: 82, source: 'Naukri', skills: 'C#, SQL', ...o });
const setup = () => { const { D1, db } = makeDb(); db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('quiet_start','off')").run(); return { env: makeEnv(D1) }; }; // quiet hours off: these tests must not depend on the time of day

// ------------------------------------------------------------------ jobs: mail meaning
test('classifyMail: offer beats rejection beats interview; thank-you is only an acknowledgement', () => {
  assert.equal(classifyMail('Offer letter from Acme', 'We are pleased to offer you'), 'offer');
  assert.equal(classifyMail('Update on your application', 'Unfortunately we will not be moving forward'), 'rejected');
  assert.equal(classifyMail('We enjoyed the interview', 'but unfortunately other candidates were selected'), 'rejected');
  assert.equal(classifyMail('Interview invite', 'Please schedule a call'), 'interview');
  assert.equal(classifyMail('Online test link', 'HackerRank assessment inside'), 'interview');
  assert.equal(classifyMail('Thank you for applying', 'We have received your application'), null);
  assert.equal(classifyMail('Hello from the recruiter', 'Can you share your notice period?'), 'replied');
});

test('companyMatches: legal suffixes ignored, short one-word names never match by accident', () => {
  assert.equal(normCompany('Acme Technologies Pvt. Ltd.'), 'acme');
  assert.ok(companyMatches('Acme Technologies Pvt Ltd', 'Interview at Acme', 'Priya <hr@acme.com>'), 'short name: the sender domain must carry it');
  assert.ok(!companyMatches('Acme Technologies Pvt Ltd', 'Interview at Acme', 'hr@gmail.com'), 'short name only in text: not enough');
  assert.ok(companyMatches('Zoho Corporation', '', 'jobs@mail.zoho.com'));
  assert.ok(companyMatches('Freshworks Inc', 'Freshworks interview round'));
  assert.ok(companyMatches('Tata Consultancy Services', 'tata consultancy services - next round'));
  assert.ok(!companyMatches('Go', 'Please go ahead and go home'));
  assert.ok(!companyMatches('Hub Pvt Ltd', 'github hub', 'x@github.com'), 'three-letter name must be the whole domain label');
  assert.ok(!companyMatches('Acme', 'academy of arts', 'x@academy.org'));
  assert.ok(!companyMatches('Freshworks', 'freshworkshop'), 'must be a whole word');
});

test('nextStatus only moves forward or closes; never drags back', () => {
  assert.equal(nextStatus('applied', 'replied'), 'replied');
  assert.equal(nextStatus('replied', 'interview'), 'interview');
  assert.equal(nextStatus('interview', 'replied'), 'interview');
  assert.equal(nextStatus('interview', 'rejected'), 'rejected');
  assert.equal(nextStatus('offer', 'rejected'), 'offer');
  assert.equal(nextStatus('rejected', 'interview'), 'rejected');
});

// ------------------------------------------------------------------ jobs: storage
test('cleanIncoming: needs title+company, https links only, match clamped, key stable', () => {
  assert.equal(cleanIncoming({ title: 'x' }), null);
  assert.equal(cleanIncoming(null), null);
  const j = cleanIncoming(J({ apply_link: 'javascript:alert(1)', match_pct: 400 }))!;
  assert.equal(j.apply_link, ''); assert.equal(j.match_pct, 100);
  assert.equal(j.key, jobKey('Acme Technologies Pvt Ltd', 'Backend Engineer'));
  assert.equal(jobKey('A b', 'C-d'), 'abcd');
});

test('upsertJobs: same job twice is one row, and Boss\'s status is never reset', async () => {
  const { env } = setup();
  assert.deepEqual(await upsertJobs(env, [J(), J({ title: 'Java Dev', company: 'Beta' }), { bad: 1 }]), { added: 2, seen: 0, skipped: 1 });
  const first = (await listJobs(env, { status: 'new' }))[0];
  await setStatus(env, first.id, 'applied');
  assert.deepEqual(await upsertJobs(env, [J(), J({ match_pct: 10 })]), { added: 0, seen: 2, skipped: 0 });
  assert.equal((await getJob(env, first.id))!.status, 'applied');
  assert.equal((await getJob(env, first.id))!.match_pct, 82, 'existing row untouched');
});

test('applyAll queues only NEW jobs with a link at/above the match limit, best first, capped', async () => {
  const { env } = setup();
  await upsertJobs(env, [J(), J({ company: 'B', match_pct: 90 }), J({ company: 'C', match_pct: 40 }), J({ company: 'D', apply_link: '' }), J({ company: 'E', match_pct: 70 })]);
  const q = await applyAll(env, { minMatch: 60, limit: 2 });
  assert.deepEqual(q.map((j) => j.company), ['B', 'Acme Technologies Pvt Ltd']);
  assert.ok(q.every((j) => j.status === 'queued'));
  const c = await jobCounts(env);
  assert.equal(c.queued, 2); assert.equal(c.new, 3);
  assert.equal((await applyAll(env, { minMatch: 60, limit: 25 })).length, 3, 'queue now also holds E');
});

test('setStatus applied stamps the date and a 7-day follow-up; closing clears it; setStatusMany protects offers', async () => {
  const { env } = setup();
  await upsertJobs(env, [J(), J({ company: 'B' })]);
  const [a, b] = await listJobs(env, { status: 'new' });
  const t0 = 1_800_000_000_000;
  const done = (await setStatus(env, a.id, 'applied', 'via portal', t0))!;
  assert.equal(done.applied_at, t0); assert.equal(done.followup_at, t0 + 7 * 86_400_000); assert.equal(done.note, 'via portal');
  assert.equal((await setStatus(env, a.id, 'rejected', undefined, t0 + 1))!.followup_at, null);
  await setStatus(env, b.id, 'offer');
  assert.equal(await setStatusMany(env, [a.id, b.id, 999], 'applied'), 0, 'rejected and offer rows are left alone');
  assert.equal(await setStatus(env, 12345, 'applied'), null);
});

// ------------------------------------------------------------------ jobs: alerts
test('newJobAlert: one message for good matches, low ones are marked told silently, nothing repeats', async () => {
  const { env } = setup();
  const net = stubFetch({});
  try {
    await upsertJobs(env, [J({ match_pct: 91 }), J({ company: 'Low', match_pct: 20 })]);
    assert.equal(await newJobAlert(env), 1);
    assert.equal(net.sent.length, 1);
    assert.match(net.sent[0].text, /Naye jobs mile/); assert.match(net.sent[0].text, /Acme/); assert.doesNotMatch(net.sent[0].text, /Low/);
    assert.equal(await newJobAlert(env), 0);
    assert.equal(net.sent.length, 1);
    assert.equal(await alertMin(env), 60);
    await setSetting(env, 'jobs_alert_min', '95');
    assert.equal(await alertMin(env), 95);
  } finally { net.restore(); }
});

test('followUps: once a day after 10:00 IST, each stale application once', async () => {
  const { env } = setup();
  const net = stubFetch({});
  try {
    await upsertJobs(env, [J()]);
    const j = (await listJobs(env, {}))[0];
    const applied = Date.parse('2026-12-01T10:00:00+05:30');
    await setStatus(env, j.id, 'applied', undefined, applied);
    const early = Date.parse('2026-12-09T09:00:00+05:30');
    assert.equal(await followUps(env, early), 0, 'before 10:00 IST nothing is sent');
    const later = Date.parse('2026-12-09T10:30:00+05:30');
    assert.equal(await followUps(env, later), 1);
    assert.match(net.sent[0].text, /7 din se koi jawab nahi/);
    assert.equal(await followUps(env, later + 60_000), 0, 'same day: not again');
    assert.equal((await getJob(env, j.id))!.followup_at, null);
  } finally { net.restore(); }
});

test('mailReplies: matches the company, moves status forward, pings, remembers the mail, skips when idle or Google not connected', async () => {
  const { env } = setup();
  const net = stubFetch({});
  const mail = (id: string, from: string, subject: string, snippet = '') => ({ id, from, subject, date: '', snippet });
  let calls = 0;
  const deps = (items: ReturnType<typeof mail>[], connected = true) => ({
    isConnected: async () => connected,
    newMails: async () => { calls++; return { items, hidden: 0, allIds: items.map((i) => i.id), more: 0 }; },
  });
  try {
    const t = 1_800_000_000_000;
    assert.equal(await mailReplies(env, t, deps([])), 0);
    assert.equal(calls, 0, 'no applied job: Gmail is not even asked');

    await upsertJobs(env, [J(), J({ company: 'Beta Labs', title: 'Dev' })]);
    for (const j of await listJobs(env, {})) await setStatus(env, j.id, 'applied');

    assert.equal(await mailReplies(env, t + 31 * 60_000, deps([mail('m0', 'x@y.com', 'interview', '')], false)), 0);
    assert.equal(calls, 0, 'Google not connected');

    const items = [
      mail('m1', 'Priya <hr@acme.com>', 'Interview invite - Backend Engineer', 'Please pick a slot with Acme'),
      mail('m2', 'jobs@betalabs.io', 'Thank you for applying', 'We have received your application at Beta Labs'),
      mail('m3', 'news@random.com', 'Weekly digest', 'nothing'),
    ];
    assert.equal(await mailReplies(env, t + 70 * 60_000, deps(items)), 1);
    const byCo = Object.fromEntries((await listJobs(env, {})).map((j) => [j.company, j]));
    assert.equal(byCo['Acme Technologies Pvt Ltd'].status, 'interview');
    assert.equal(byCo['Beta Labs'].status, 'applied', 'acknowledgement changes nothing');
    assert.match(net.sent.at(-1)!.text, /interview/i);
    assert.deepEqual(JSON.parse((await getSetting(env, 'jobs_mail_seen'))!).sort(), ['m1', 'm2', 'm3']);

    const before = calls;
    assert.equal(await mailReplies(env, t + 71 * 60_000, deps(items)), 0);
    assert.equal(calls, before, 'rate limited to once per 30 minutes');
    const rej = [mail('m4', 'hr@betalabs.io', 'Application update', 'Unfortunately we will not be moving forward with Beta Labs')];
    assert.equal(await mailReplies(env, t + 200 * 60_000, deps(rej)), 1);
    assert.equal((await listJobs(env, { q: 'Beta' }))[0].status, 'rejected');
  } finally { net.restore(); }
});

test('jobsCommand: tracker, apply all with links, done all, status, alert, and ignores other text', async () => {
  const { env } = setup();
  assert.equal(await jobsCommand(env, '/task add milk'), null);
  assert.equal(await jobsCommand(env, '/jobsx'), null);
  await upsertJobs(env, [J(), J({ company: 'B', match_pct: 75 })]);
  assert.match((await jobsCommand(env, '/jobs'))!, /Naye: 2/);
  const apply = (await jobsCommand(env, '/jobs apply all'))!;
  assert.match(apply, /2 job queue mein/); assert.match(apply, /https:\/\/example\.com\/apply\/1/);
  assert.match((await jobsCommand(env, '/jobs done all'))!, /2 job "applied" mark ho gaye/);
  assert.match((await jobsCommand(env, '/jobs track'))!, /Applied: 2/);
  const id = (await listJobs(env, {}))[0].id;
  assert.match((await jobsCommand(env, `/job ${id} interview phone round`))!, /ab: interview/);
  assert.equal((await getJob(env, id))!.note, 'phone round');
  assert.match((await jobsCommand(env, '/job 99999 offer'))!, /nahi mila/);
  assert.match((await jobsCommand(env, '/job abc'))!, /Aise likho/);
  assert.match((await jobsCommand(env, '/jobs alert 70'))!, /70%/);
  assert.equal(await alertMin(env), 70);
  assert.match((await jobsCommand(env, '/jobs apply all 99'))!, /nahi mila/);
});

// ------------------------------------------------------------------ shorts
test('plan: Kira\'s theme table matches shorts/config/weekly_plan.json, and dayOf uses IST weekdays', () => {
  const plan = JSON.parse(readFileSync(new URL('../shorts/config/weekly_plan.json', import.meta.url), 'utf8'));
  for (const d of DAYS) assert.equal(THEMES[d], plan[d].theme, d);
  assert.equal(dayOf('2026-12-16'), 'wed'); assert.equal(dayOf('2026-12-14'), 'mon'); assert.equal(dayOf('2026-12-20'), 'sun');
});

test('plan: the trending entry matches TRENDING_THEME and is not a weekday', () => {
  const plan = JSON.parse(readFileSync(new URL('../shorts/config/weekly_plan.json', import.meta.url), 'utf8'));
  assert.equal(plan.trending.theme, TRENDING_THEME); assert.equal(isDay('trending'), false);
});

test('extra trending Shorts never count as today\'s Short, and /short trend dispatches trending', async () => {
  const { env } = setup();
  const t = Date.parse('2026-12-16T14:00:00+05:30');
  await recordShort(env, { ist_day: '2026-12-16', theme: TRENDING_THEME, topic: 't', title: 'Extra trailer buzz', video_id: 'trend12345X', privacy: 'public' }, t);
  assert.equal(await todaysShort(env, t), null);
  await recordShort(env, { ist_day: '2026-12-16', theme: 'DC Lore Wednesday', topic: 't', title: 'Daily', video_id: 'daily12345X', privacy: 'public' }, t);
  assert.equal((await todaysShort(env, t))?.title, 'Daily');
  const calls: any[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (_u: any, init: any) => { calls.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }) as any;
  try {
    const e = { ...env, GITHUB_TOKEN: 't', GITHUB_REPO: 'a/b' } as any;
    assert.match((await shortsCommand(e, '/short trend'))!, /shuru ho gaya/);
    assert.equal(calls[0].inputs.trending, 'true'); assert.equal(calls[0].inputs.force, 'false');
  } finally { globalThis.fetch = orig; }
});

test('recordShort: validates, ignores the same video twice, keeps dry runs out of "today"', async () => {
  const { env } = setup();
  assert.equal(await recordShort(env, { title: '' }), null);
  assert.equal(await recordShort(env, { ist_day: 'bad', title: 'x' }), null);
  const t = Date.parse('2026-12-16T14:00:00+05:30');
  const a = await recordShort(env, { ist_day: '2026-12-16', theme: 'Wed', topic: 't', title: 'Caching in 45s', video_id: 'abc12345XYZ', privacy: 'public', dry_run: false }, t);
  const b = await recordShort(env, { ist_day: '2026-12-16', title: 'Caching in 45s', video_id: 'abc12345XYZ' }, t + 1);
  assert.equal(a!.id, b!.id);
  assert.equal((await listShorts(env)).length, 1);
  assert.equal((await todaysShort(env, t))!.title, 'Caching in 45s');
  const { env: e2 } = setup();
  await recordShort(e2, { ist_day: '2026-12-16', title: 'Dry', dry_run: true }, t);
  assert.equal(await todaysShort(e2, t), null);
});

test('streak counts consecutive days ending today or yesterday', () => {
  assert.equal(streak(['2026-12-16', '2026-12-15', '2026-12-14', '2026-12-12'], '2026-12-16'), 3);
  assert.equal(streak(['2026-12-15', '2026-12-14'], '2026-12-16'), 2, 'today not done yet');
  assert.equal(streak(['2026-12-10'], '2026-12-16'), 0);
});

test('triggerShort: explains missing setup, sends the right GitHub call, explains failures', async () => {
  const { env } = setup();
  assert.match((await triggerShort(env)).message, /GITHUB_TOKEN/);
  const e = makeEnv(env.DB, { GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/kira' });
  assert.match((await triggerShort(e, { day: 'xyz' })).message, /Din galat/);
  let seen: any = null;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => { seen = { url: String(url), init }; return new Response(null, { status: 204 }); }) as typeof fetch;
  try {
    const r = await triggerShort(e, { topic: 'Redis TTL', day: 'thu', dry_run: true });
    assert.equal(r.ok, true); assert.match(r.message, /dry run/);
    assert.equal(seen.url, 'https://api.github.com/repos/me/kira/actions/workflows/shorts.yml/dispatches');
    assert.deepEqual(JSON.parse(seen.init.body), { ref: 'main', inputs: { topic: '', idea: 'Redis TTL', idea_id: '', day: 'thu', dry_run: 'true', force: 'false', trending: 'false' } });
    assert.equal(seen.init.headers.authorization, 'Bearer ghp_x');
    globalThis.fetch = (async () => new Response('no', { status: 404 })) as typeof fetch;
    assert.match((await triggerShort(e)).message, /nahi mila/);
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    assert.equal((await triggerShort(e)).ok, false);
  } finally { globalThis.fetch = real; }
});

test('shortsTick: silent before 23:30 IST, silent until a first real Short exists, alerts once when today is missing', async () => {
  const { env } = setup();
  const net = stubFetch({});
  try {
    const day = '2026-12-16';
    const at = (hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:30`);
    assert.equal(await shortsTick(env, at('22:00')), false);
    assert.equal(await shortsTick(env, at('23:35')), false, 'never made a Short yet: do not nag');
    assert.equal(net.sent.length, 0);
    await recordShort(env, { ist_day: '2026-12-15', title: 'Yesterday', video_id: 'vid11111111' }, at('10:00') - 86_400_000);
    await setSetting(env, 'shorts_miss_day', '');
    assert.equal(await shortsTick(env, at('23:40')), true);
    assert.match(net.sent.at(-1)!.text, /DC Lore Wednesday/);
    assert.equal(await shortsTick(env, at('23:45')), false, 'once a day');
    await setSetting(env, 'shorts_miss_day', ''); await setSetting(env, 'shorts_watch', 'off');
    assert.equal(await shortsTick(env, at('23:50')), false);
  } finally { net.restore(); }
});

test('shortsCommand: status, plan, now (needs GitHub), watch, and ignores other text', async () => {
  const { env } = setup();
  assert.equal(await shortsCommand(env, '/shopping'), null);
  assert.match((await shortsCommand(env, '/short'))!, /abhi nahi bana/);
  assert.match((await shortsCommand(env, '/short plan'))!, /MON: Marvel Theory Monday/);
  assert.match((await shortsCommand(env, '/short now'))!, /GITHUB_TOKEN/);
  assert.match((await shortsCommand(env, '/short day zzz'))!, /Aise likho/);
  assert.match((await shortsCommand(env, '/short watch off'))!, /band/);
  assert.equal(await getSetting(env, 'shorts_watch'), 'off');
});

// ------------------------------------------------------------------ shorts: idea queue (v5.16.1)
test('ideas: queue is oldest-first, dedupes, rejects too-short and too-many, drop only works on queued', async () => {
  const { env } = setup();
  assert.equal((await addIdea(env, 'short')).ok, false);
  const a = await addIdea(env, 'Why async void is dangerous in C#, with a small example');
  const b = await addIdea(env, '  Redis   TTL gotcha   for beginners ');
  assert.ok(a.ok && b.ok && !a.duplicate);
  const again = await addIdea(env, 'Why async void is dangerous in C#, with a small example');
  assert.ok(again.ok && again.duplicate && again.idea.id === (a as any).idea.id);
  assert.equal((await nextIdea(env))!.text, 'Why async void is dangerous in C#, with a small example');
  assert.equal((await listIdeas(env)).length, 2);
  assert.equal(await dropIdea(env, (a as any).idea.id), true);
  assert.equal(await dropIdea(env, (a as any).idea.id), false, 'already dropped');
  assert.equal((await nextIdea(env))!.text, 'Redis TTL gotcha for beginners');
  assert.equal(cleanIdea('x'.repeat(3000)).length, 1500);
  assert.equal(cleanIdea('a\u0000b\n\n\n\nc'), 'ab\n\nc');
  const { env: e2 } = setup();
  for (let i = 0; i < MAX_QUEUED; i++) await addIdea(e2, `idea number ${i} for a short`);
  const over = await addIdea(e2, 'one more idea than allowed');
  assert.equal(over.ok, false);
});

test('a real Short marks its queue idea used; a dry run leaves it queued', async () => {
  const { env } = setup();
  const r = (await addIdea(env, 'Explain Span<T> with one example')) as any;
  await recordShort(env, { ist_day: '2026-12-16', title: 'Dry', dry_run: true, idea_id: r.idea.id });
  assert.equal((await listIdeas(env)).length, 1);
  await recordShort(env, { ist_day: '2026-12-16', title: 'Span in 45s', video_id: 'span1234567', idea_id: r.idea.id });
  assert.equal((await listIdeas(env)).length, 0);
  assert.equal((await listIdeas(env, 'recent'))[0].status, 'used');
});

test('shortsCommand ideas: add, list, drop, make (needs GitHub), second Short today needs "force"', async () => {
  const { env: base } = setup();
  const env = makeEnv(base.DB, { GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/kira' });
  assert.match((await shortsCommand(env, '/short idea no'))!, /kam se kam 8/);
  assert.match((await shortsCommand(env, '/short idea Explain ConfigureAwait false in 45 seconds'))!, /Idea queue mein \(#1\)/);
  assert.match((await shortsCommand(env, '/short idea Explain ConfigureAwait false in 45 seconds'))!, /pehle se queue mein/);
  assert.match((await shortsCommand(env, '/short ideas'))!, /#1 Explain ConfigureAwait/);
  const calls: any[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: any, init: any) => { calls.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }) as typeof fetch;
  try {
    assert.match((await shortsCommand(env, '/short make 1'))!, /Short shuru ho gaya/);
    assert.deepEqual([calls[0].inputs.idea, calls[0].inputs.idea_id, calls[0].inputs.force], ['Explain ConfigureAwait false in 45 seconds', '1', 'false']);
    assert.match((await shortsCommand(env, '/short make 99'))!, /queue mein nahi/);
    await recordShort(env, { ist_day: istDay(), title: 'Done today', video_id: 'today123456' });
    assert.match((await shortsCommand(env, '/short now Explain Span<T> properly'))!, /ban chuka hai.*force/);
    assert.equal(calls.length, 1, 'nothing was sent');
    assert.match((await shortsCommand(env, '/short now force Explain Span<T> properly'))!, /Short shuru ho gaya/);
    assert.deepEqual([calls[1].inputs.idea, calls[1].inputs.force], ['Explain Span<T> properly', 'true']);
  } finally { globalThis.fetch = real; }
  assert.match((await shortsCommand(env, '/short drop 1'))!, /hata diya/);
  assert.match((await shortsCommand(env, '/short drop 1'))!, /koi idea queue mein nahi/);
});
const istDay = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// ------------------------------------------------------------------ v5.17: Shorts made in advance (the queue)
test('queue: the pipeline sends the whole list, junk is dropped, and the status and /short queue show it', async () => {
  const { env } = setup();
  const { saveQueue, getQueue } = await import('../src/shorts/store.ts');
  assert.deepEqual(await getQueue(env), []);
  const saved = await saveQueue(env, [
    { day: '2026-12-19', theme: 'Mahabharat Ki Kahani', title: 'Karna (Part 1/2)', topic: 'Karna', seconds: 54.3, quality: 8, part: 1, parts_total: 2 },
    { day: 'bad', title: 'x' }, { day: '2026-12-20', title: '' }, 'junk', null,
    { day: '2026-12-20', theme: 'Mahabharat Ki Kahani', title: 'Karna (Part 2/2)', seconds: 99999, quality: 'high', part: 2, parts_total: 2 },
  ]);
  assert.equal(saved.length, 2);
  const q = await getQueue(env);
  assert.equal(q[1].seconds, 600, 'clamped'); assert.equal(q[1].quality, null);
  assert.match((await shortsCommand(env, '/short queue'))!, /2026-12-19 \| Karna \(Part 1\/2\) \| 54s\n2026-12-20 \| Karna \(Part 2\/2\) \| 600s/);
  assert.match((await shortsCommand(env, '/short'))!, /Aage ke liye taiyaar: 2/);
  await saveQueue(env, []);
  assert.deepEqual(await getQueue(env), []);
  assert.match((await shortsCommand(env, '/short queue'))!, /koi Short taiyaar nahi/);
});

test('queue: prepare and post_queued are only sent when asked; "make now" sends neither', async () => {
  const { env } = setup();
  const e = makeEnv(env.DB, { GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/kira' });
  const seen: any[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: any, init: any) => { seen.push(JSON.parse(init.body).inputs); return new Response(null, { status: 204 }); }) as typeof fetch;
  try {
    assert.match((await triggerShort(e, { prepare: true })).message, /Aage ke liye Short banana/);
    assert.match((await triggerShort(e, { post_queued: true, force: true })).message, /upload ho raha/);
    assert.match((await triggerShort(e, { idea: 'Karna ka daan' })).message, /Naya Short/);
  } finally { globalThis.fetch = real; }
  assert.equal(seen[0].prepare, 'true'); assert.equal(seen[0].post_queued, undefined);
  assert.equal(seen[1].post_queued, 'true'); assert.equal(seen[1].force, 'true');
  assert.equal(seen[2].prepare, undefined); assert.equal(seen[2].post_queued, undefined);
});

test('queue: an idea already used by a Short that is waiting is skipped by nextIdea', async () => {
  const { env } = setup();
  const a = await addIdea(env, 'first idea about Karna and his kavach');
  const b = await addIdea(env, 'second idea about Ekalavya and his thumb');
  assert.ok(a.ok && b.ok);
  assert.equal((await nextIdea(env))!.id, (a as any).idea.id);
  assert.equal((await nextIdea(env, [(a as any).idea.id]))!.id, (b as any).idea.id);
  assert.equal(await nextIdea(env, [(a as any).idea.id, (b as any).idea.id]), null);
  assert.equal((await nextIdea(env, [NaN, -1, 1.5] as number[]))!.id, (a as any).idea.id, 'junk ids are ignored');
});
