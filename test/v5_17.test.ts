import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { mountIngest } from '../src/ingest.ts';
import { upsertJobs, getJob, jobKey } from '../src/jobs/store.ts';
import { autoBacklog, autoPlan, autoSupported, getAutoApply, saveAutoApply } from '../src/jobs/autoapply.ts';
import { jobsCommand } from '../src/jobs/commands.ts';

const KEY = 'k'.repeat(20);
const GH = 'https://boards.greenhouse.io/acme/jobs/1';
const J = (o: Record<string, unknown> = {}) => ({ title: 'Backend Engineer', company: 'Acme', location: 'Noida', apply_link: GH, match_pct: 82, source: 'Naukri', skills: 'C#', ...o });
const setup = () => {
  const { D1, db } = makeDb();
  db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('quiet_start','off')").run();
  const env = makeEnv(D1, { INGEST_KEY: KEY } as any);
  const app = new Hono<{ Bindings: any }>(); mountIngest(app);
  const call = (path: string, body?: unknown) => app.request(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-ingest-key': KEY, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  return { env, call };
};

test('autoSupported: only https Greenhouse / Lever forms', () => {
  assert.ok(autoSupported('https://boards.greenhouse.io/x/jobs/1'));
  assert.ok(autoSupported('https://jobs.lever.co/x/abc'));
  assert.ok(!autoSupported('http://jobs.lever.co/x'));
  assert.ok(!autoSupported('https://www.naukri.com/job-1'));
  assert.ok(!autoSupported('https://jobs.lever.co.evil.com/x'));
  assert.ok(!autoSupported('not a url'));
});

test('auto apply settings: default OFF, bad values ignored, clamped', async () => {
  const { env } = setup();
  assert.deepEqual(await getAutoApply(env), { enabled: false, min: 70, limit: 15 });
  assert.deepEqual(await saveAutoApply(env, { enabled: true, min: 85, limit: 10 }), { enabled: true, min: 85, limit: 10 });
  assert.deepEqual(await saveAutoApply(env, { enabled: 'yes', min: 'abc', limit: 500 }), { enabled: true, min: 85, limit: 50 }, 'text ignored, big number clamped');
});

test('/jobs auto command: status, on/off, match, limit, bad input', async () => {
  const { env } = setup();
  assert.match((await jobsCommand(env, '/jobs auto'))!, /band/);
  assert.match((await jobsCommand(env, '/jobs auto on'))!, /CHALU/);
  assert.match((await jobsCommand(env, '/jobs auto 75'))!, /75%/);
  assert.match((await jobsCommand(env, '/jobs auto limit 5'))!, /max 5/);
  assert.match((await jobsCommand(env, '/jobs auto limit 99'))!, /1 se 50/);
  assert.match((await jobsCommand(env, '/jobs auto 150'))!, /1 se 100/);
  assert.match((await jobsCommand(env, '/jobs auto off'))!, /band/);
  assert.match((await jobsCommand(env, '/jobs help'))!, /\/jobs auto/);
});

test('backlog: only NEW, supported-form jobs at/above the match limit, best first', async () => {
  const { env } = setup();
  await upsertJobs(env, [J(), J({ company: 'B', match_pct: 95, apply_link: 'https://jobs.lever.co/b/1' }), J({ company: 'C', match_pct: 50 }), J({ company: 'D', apply_link: 'https://www.naukri.com/x' })]);
  const b = await autoBacklog(env, 70, 10);
  assert.deepEqual(b.map((j) => j.company), ['B', 'Acme']);
  assert.equal((await autoBacklog(env, 70, 1)).length, 1);
  assert.equal((await autoBacklog(env, 70, 0)).length, 0);
});

test('/ingest/auto-apply: off by default (no backlog), on gives the plan with what is left today', async () => {
  const { env, call } = setup();
  await upsertJobs(env, [J()]);
  let p: any = await (await call('/ingest/auto-apply')).json();
  assert.equal(p.enabled, false); assert.deepEqual(p.backlog, []);
  await saveAutoApply(env, { enabled: true, limit: 3 });
  p = await autoPlan(env);
  assert.equal(p.left, 3); assert.equal(p.backlog.length, 1);
  assert.equal((await call('/ingest/auto-apply')).status, 200);
  const bad = await new Hono<{ Bindings: any }>().request('/x', {}, env); assert.equal(bad.status, 404);
});

test('claim -> applied: marks applied, tells Boss, never twice; failed form stays in the manual queue', async () => {
  const { env, call } = setup();
  const t = stubFetch({});
  try {
    await saveAutoApply(env, { enabled: true });
    await upsertJobs(env, [J(), J({ company: 'B', title: 'Dev', apply_link: 'https://jobs.lever.co/b/1' })]);
    assert.equal(((await (await call('/ingest/jobs/apply', { company: 'Acme', title: 'Backend Engineer', state: 'claim' })).json()) as any).ok, true);
    assert.equal(((await (await call('/ingest/jobs/apply', { company: 'Acme', title: 'Backend Engineer', state: 'claim' })).json()) as any).ok, false, 'second claim refused');
    assert.equal(((await (await call('/ingest/jobs/apply', { company: 'Acme', title: 'Backend Engineer', state: 'applied' })).json()) as any).ok, true);
    const row = (await env.DB.prepare('SELECT id FROM jobs WHERE company=?').bind('Acme').first<{ id: number }>())!;
    const j = (await getJob(env, row.id))!;
    assert.equal(j.status, 'applied'); assert.equal(j.note, 'auto applied'); assert.ok(j.applied_at && j.followup_at);
    assert.ok(t.sent.some((m) => /Auto apply ho gaya.*Acme/.test(m.text)), 'Telegram message sent');
    await call('/ingest/jobs/apply', { company: 'B', title: 'Dev', state: 'claim' });
    await call('/ingest/jobs/apply', { company: 'B', title: 'Dev', state: 'manual' });
    const b = (await env.DB.prepare('SELECT id FROM jobs WHERE company=?').bind('B').first<{ id: number }>())!;
    assert.equal((await getJob(env, b.id))!.status, 'queued');
    assert.match((await getJob(env, b.id))!.note, /manual/);
  } finally { t.restore?.(); }
});

test('daily cap: claim is refused once the limit of auto applied jobs is used; unsupported links are never claimed', async () => {
  const { env, call } = setup();
  const t = stubFetch({});
  try {
    await saveAutoApply(env, { enabled: true, limit: 1 });
    await upsertJobs(env, [J(), J({ company: 'B', apply_link: 'https://jobs.lever.co/b/1' }), J({ company: 'N', apply_link: 'https://www.naukri.com/x' })]);
    const claim = async (company: string) => ((await (await call('/ingest/jobs/apply', { company, title: 'Backend Engineer', state: 'claim' })).json()) as any).ok;
    assert.equal(await claim('N'), false, 'naukri link: not a supported form');
    assert.equal(await claim('Acme'), true);
    await call('/ingest/jobs/apply', { company: 'Acme', title: 'Backend Engineer', state: 'applied' });
    assert.equal(await claim('B'), false, 'cap of 1 reached');
    const p: any = await autoPlan(env); assert.equal(p.left, 0); assert.deepEqual(p.backlog, []);
    assert.ok(jobKey('Acme', 'Backend Engineer'));
  } finally { t.restore?.(); }
});

// ------------------------------------------------------------------ login sessions (Naukri etc.)
import { listSessions, loadSession, saveSession, siteOf } from '../src/jobs/sessions.ts';
const ENC = Buffer.alloc(32, 7).toString('base64');
const STATE = JSON.stringify({ cookies: [{ name: 'nauk_at', value: 'SECRET-COOKIE', domain: '.naukri.com' }], origins: [] });
const NK = 'https://www.naukri.com/job-listings-dev-1';

test('sessions: stored encrypted, round-trips, refuses without TOKEN_ENC_KEY, junk and unknown sites', async () => {
  const { env } = setup();
  assert.equal(await saveSession(env, 'naukri', STATE), 'no-key');
  (env as any).TOKEN_ENC_KEY = ENC;
  assert.equal(await saveSession(env, 'linkedin', STATE), 'bad');
  assert.equal(await saveSession(env, 'naukri', '{"cookies":[]}'), 'bad');
  assert.equal(await saveSession(env, 'naukri', 'nope'), 'bad');
  assert.equal(await saveSession(env, 'naukri', STATE), 'ok');
  const raw = await env.DB.prepare('SELECT blob FROM job_sessions').first<{ blob: string }>();
  assert.ok(!raw!.blob.includes('SECRET-COOKIE'), 'cookie never stored in clear');
  assert.equal(await loadSession(env, 'naukri'), STATE);
  assert.deepEqual((await listSessions(env)).map((x) => x.site), ['naukri']);
  assert.equal(siteOf(NK), 'naukri'); assert.equal(siteOf('https://naukri.com.evil.io/x'), null); assert.equal(siteOf('https://www.linkedin.com/jobs/1'), null);
});

test('ingest session routes + Naukri jobs become auto-appliable only after login is saved; expired login is dropped and Boss told', async () => {
  const { env, call } = setup();
  (env as any).TOKEN_ENC_KEY = ENC;
  const t = stubFetch({});
  try {
    await saveAutoApply(env, { enabled: true });
    await upsertJobs(env, [J({ company: 'N', apply_link: NK })]);
    assert.equal(((await (await call('/ingest/jobs/apply', { company: 'N', title: 'Backend Engineer', state: 'claim' })).json()) as any).ok, false, 'no login yet');
    assert.deepEqual((await autoPlan(env)).backlog, []);
    assert.equal(((await (await call('/ingest/job-session', { site: 'naukri', state: STATE })).json()) as any).ok, true);
    assert.deepEqual((await autoPlan(env)).sites, ['naukri']);
    assert.equal((await autoPlan(env)).backlog.length, 1);
    assert.equal(((await (await call('/ingest/job-session?site=naukri')).json()) as any).state, STATE);
    assert.equal(((await (await call('/ingest/jobs/apply', { company: 'N', title: 'Backend Engineer', state: 'claim' })).json()) as any).ok, true);
    await call('/ingest/job-session', { site: 'naukri', expired: true });
    assert.equal(((await (await call('/ingest/job-session?site=naukri')).json()) as any).state, null);
    assert.ok(t.sent.some((m) => /Naukri ka login expire.*login_once\.py naukri/.test(m.text)));
    assert.equal((await call('/ingest/job-session', { site: 'x', state: STATE })).status, 400);
  } finally { t.restore?.(); }
});

test('ingest: /ingest/short/queue stores the list of Shorts made in advance; /ingest/short/idea?skip= skips ideas already waiting', async () => {
  const { env, call } = setup();
  const { getQueue } = await import('../src/shorts/store.ts');
  const { addIdea } = await import('../src/shorts/ideas.ts');
  const r = await call('/ingest/short/queue', { items: [{ day: '2026-12-19', theme: 'Mahabharat Ki Kahani', title: 'Karna (Part 1/2)', seconds: 54, quality: 8, part: 1, parts_total: 2 }] });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, items: 1 });
  assert.equal((await getQueue(env))[0].title, 'Karna (Part 1/2)');
  assert.equal((await call('/ingest/short/queue', { items: [] })).status, 200);
  assert.deepEqual(await getQueue(env), []);
  const app2 = new Hono<{ Bindings: any }>(); mountIngest(app2);
  assert.equal((await app2.request('/ingest/short/queue', { method: 'POST', headers: { 'x-ingest-key': 'wrong'.repeat(5), 'content-type': 'application/json' }, body: '{}' }, env)).status, 403);
  const a = await addIdea(env, 'first idea about Karna and his kavach') as any, b = await addIdea(env, 'second idea about Ekalavya and his thumb') as any;
  assert.equal((await (await call('/ingest/short/idea')).json() as any).idea.id, a.idea.id);
  assert.equal((await (await call(`/ingest/short/idea?skip=${a.idea.id}`)).json() as any).idea.id, b.idea.id);
  assert.equal((await (await call(`/ingest/short/idea?skip=${a.idea.id},${b.idea.id},x`)).json() as any).idea, null);
});
