// v5.21 Jobs: platform table, pasted-cookie login, Boss's auto apply rules, preview, test run, stats and details.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv } from './helpers.ts';
import { applyRoute, autoSkipReason, cleanOff, platformOf, PLATFORMS } from '../src/jobs/platforms.ts';
import { parseCookiePaste, saveCookiePaste, sessionDetails, loadSession, SESSION_SITES } from '../src/jobs/sessions.ts';
import { autoPlan, autoPreview, getAutoApply, saveAutoApply } from '../src/jobs/autoapply.ts';
import { cleanResult, resultText, runAutoNow } from '../src/jobs/autorun.ts';
import { upsertJobs } from '../src/jobs/store.ts';
import { setSetting } from '../src/db.ts';
import { saveEdits } from '../src/jobs/profile.ts';
import { saveResumeFile } from '../src/jobs/resumefile.ts';

const KEY = Buffer.alloc(32, 9).toString('base64');
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const job = (n: number, link: string, o: Record<string, unknown> = {}) => ({ title: `Java Dev ${n}`, company: `Co${n}`, apply_link: link, source: 'x', match_pct: 90 - n, ...o });

test('platforms: every site has a mode, LinkedIn is never automated, and the session sites match the login list', () => {
  assert.equal(platformOf('https://www.linkedin.com/jobs/view/1')!.mode, 'blocked');
  assert.equal(platformOf('https://boards.greenhouse.io/acme/jobs/1')!.key, 'greenhouse');
  assert.equal(platformOf('https://in.indeed.com/viewjob?x=1')!.key, 'indeed');
  assert.equal(platformOf('', 'Naukri')!.key, 'naukri', 'falls back to the source label');
  assert.equal(platformOf('http://jobs.lever.co/x', '')?.key, undefined, 'http is not trusted');
  assert.equal(platformOf('https://evil.test/?u=naukri.com'), null);
  assert.deepEqual(PLATFORMS.filter((p) => p.mode === 'session').map((p) => p.key).sort(), Object.keys(SESSION_SITES).sort());
  assert.ok(PLATFORMS.filter((p) => p.mode === 'form').every((p) => !p.login));
  assert.deepEqual(cleanOff('naukri, greenhouse, linkedin, junk'), ['naukri', 'greenhouse'], 'only sites that can be automated');
});

test('route: what happens to a job (auto / needs login / manual / blocked / switched off)', () => {
  assert.equal(applyRoute('https://jobs.lever.co/a/1', '', [], []).mode, 'auto');
  assert.equal(applyRoute('https://www.naukri.com/job-1', 'Naukri', [], []).mode, 'login-needed');
  assert.equal(applyRoute('https://www.naukri.com/job-1', 'Naukri', ['naukri'], []).mode, 'auto');
  assert.equal(applyRoute('https://www.naukri.com/job-1', 'Naukri', ['naukri'], ['naukri']).mode, 'off');
  assert.equal(applyRoute('https://www.linkedin.com/jobs/view/1', '', ['naukri'], []).mode, 'blocked');
  assert.equal(applyRoute('https://cutshort.io/job/1', '', [], []).mode, 'manual');
  assert.equal(applyRoute('https://acme.com/careers/1', '', [], []).mode, 'manual');
  assert.equal(applyRoute('', 'Naukri', [], []).mode, 'none');
});

test('rules: site off, company block and title words skip a job; short words need a whole word', () => {
  const rules = { off: ['lever'], block: ['acme'], words: ['intern', 'qa'] };
  const base = { title: 'Backend Developer', company: 'Beta', apply_link: 'https://boards.greenhouse.io/b/1' };
  assert.equal(autoSkipReason(base, rules), null);
  assert.match(autoSkipReason({ ...base, apply_link: 'https://jobs.lever.co/b/1' }, rules)!, /band/);
  assert.match(autoSkipReason({ ...base, company: 'ACME Corp' }, rules)!, /block/);
  assert.match(autoSkipReason({ ...base, title: 'Java Intern' }, rules)!, /intern/);
  assert.equal(autoSkipReason({ ...base, title: 'Aquaqa Developer' }, rules), null, '"qa" inside another word does not match');
  assert.match(autoSkipReason({ ...base, title: 'QA Engineer' }, rules)!, /qa/);
});

test('cookie paste: three formats, only the site\'s own domain, junk refused, stored encrypted and readable back', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY } as any);
  const editor = JSON.stringify([
    { name: 'nauk_at', value: 'tok1', domain: '.naukri.com', path: '/', expirationDate: 4_102_444_800, httpOnly: true, secure: true, sameSite: 'no_restriction' },
    { name: 'nauk_rt', value: 'tok2', domain: 'www.naukri.com', hostOnly: true, session: true },
    { name: 'evil', value: 'x', domain: '.evil.com' },
    { name: 'tracker', value: 'x', domain: '.google.com' },
  ]);
  const c = parseCookiePaste('naukri', editor);
  assert.deepEqual(c.map((x) => x.name), ['nauk_at', 'nauk_rt'], 'other domains dropped');
  assert.equal(c[0].sameSite, 'None'); assert.equal(c[1].expires, -1);
  assert.equal(parseCookiePaste('naukri', 'Cookie: a=1; b=2').length, 2, 'header line');
  assert.equal(parseCookiePaste('naukri', JSON.stringify({ cookies: JSON.parse(editor), origins: [] })).length, 2, 'playwright file');
  assert.equal(parseCookiePaste('linkedin', editor).length, 0, 'LinkedIn can never be saved');
  assert.equal(parseCookiePaste('naukri', '{bad json').length, 0);

  assert.equal((await saveCookiePaste(env, 'naukri', 'a=1')).ok, false, 'one cookie is not a login');
  assert.equal((await saveCookiePaste(env, 'linkedin', editor)).ok, false);
  const r = await saveCookiePaste(env, 'naukri', editor);
  assert.deepEqual(r, { ok: true, kept: 2 });
  const raw = await env.DB.prepare('SELECT blob FROM job_sessions WHERE site=?').bind('naukri').first<{ blob: string }>();
  assert.ok(!raw!.blob.includes('tok1'), 'encrypted at rest');
  assert.equal(JSON.parse((await loadSession(env, 'naukri'))!).cookies.length, 2);
  const d = (await sessionDetails(env)).find((s) => s.site === 'naukri')!;
  assert.equal(d.connected, true); assert.equal(d.source, 'paste'); assert.equal(d.cookies, 2); assert.equal(d.expires_at, 4_102_444_800_000);
  assert.equal((await sessionDetails(env)).find((s) => s.site === 'shine')!.connected, false);
  const noKey = makeEnv(makeDb().D1, {} as any);
  assert.match((await saveCookiePaste(noKey, 'naukri', editor) as any).error, /TOKEN_ENC_KEY/);
});

test('auto apply rules are saved, shape the plan and the preview, and a test run is flagged', async () => {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY, GITHUB_TOKEN: 't', GITHUB_REPO: 'me/kira' } as any);
  await saveEdits(env, { name: 'Deep', email: 'd@x.in', phone: '9999999999' });
  await saveResumeFile(env, Buffer.from('%PDF-1.4 test').toString('base64'));
  await saveAutoApply(env, { enabled: true, min: 50, off: ['lever', 'junk'], block: 'Acme, Globex', words: ['intern'] });
  const cfg = await getAutoApply(env);
  assert.deepEqual([cfg.off, cfg.block, cfg.words], [['lever'], ['acme', 'globex'], ['intern']]);
  await upsertJobs(env, [
    job(1, 'https://boards.greenhouse.io/a/1'), job(2, 'https://jobs.lever.co/b/2'), job(3, 'https://boards.greenhouse.io/c/3', { company: 'Acme Ltd' }),
    job(4, 'https://boards.greenhouse.io/d/4', { title: 'Java Intern' }), job(5, 'https://www.naukri.com/j-5'), job(6, 'https://www.linkedin.com/jobs/view/6'),
  ]);
  const plan = await autoPlan(env);
  assert.deepEqual(plan.backlog.map((j) => j.title), ['Java Dev 1'], 'only the job nothing blocks');
  const pv = await autoPreview(env);
  const by = Object.fromEntries(pv.rows.map((r) => [r.company, r.mode]));
  assert.deepEqual(by, { Co1: 'auto', Co2: 'off', 'Acme Ltd': 'skip', Co4: 'skip', Co5: 'login-needed', Co6: 'blocked' });
  assert.equal(pv.will_apply, 1);
  assert.match(pv.rows.find((r) => r.company === 'Acme Ltd')!.skip!, /block/);

  // test run: needs the same checks, ignores the used-up daily budget, and is flagged in the plan until cleared
  await setSetting(env, 'jobs_auto_limit', '1');
  await env.DB.prepare("UPDATE jobs SET status='applied', note='auto applied', applied_at=? WHERE id=1").bind(Date.now()).run();
  assert.equal((await runAutoNow(env)).ok, false, 'a real run is refused: limit used');
  const f = globalThis.fetch;
  globalThis.fetch = (async () => new Response(null, { status: 204 })) as any;
  try { const t = await runAutoNow(env, Date.now(), true); assert.equal(t.ok, true); assert.match(t.message, /TEST/); } finally { globalThis.fetch = f; }
  assert.equal((await autoPlan(env)).dry, true);
  const res = cleanResult({ dry: true, manual_run: true, items: [{ company: 'Co1', title: 'T', match: 90, outcome: 'manual', note: 'TEST: form poora bhar gaya' }] })!;
  assert.equal(res.dry, true); assert.match(resultText(res), /TEST run/);
});

test('routes and files: logins need an unlocked phone + confirm, and the dashboard shows platform, login and rules', () => {
  const r = read('../src/app/jobsroutes.ts');
  const save = r.slice(r.indexOf("'/jobs/sessions/save'"), r.indexOf("'/jobs/sessions/save'") + 500);
  assert.match(save, /lockedReq/); assert.match(save, /b\.confirm !== true/);
  assert.match(r.slice(r.indexOf("'/jobs/sessions/delete'"), r.indexOf("'/jobs/sessions/delete'") + 300), /lockedReq/);
  for (const p of ['/jobs/platforms', '/jobs/stats', '/jobs/:id/detail', '/jobs/:id/note', '/jobs/:id/followup', '/jobs/auto-apply/preview']) assert.ok(r.includes(`'${p}'`), p);
  const ui = read('../public/dashboard/pipelines.js');
  for (const w of ['/jobs/platforms', '/jobs/sessions/save', '/jobs/auto-apply/preview', '/jobs/stats', 'textContent']) assert.ok(ui.includes(w), w);
  assert.ok(!/innerHTML\s*=/.test(ui), 'no markup injection');
  assert.ok(read('../src/ingest.ts').includes('autoSkipReason'), 'the claim is gated by Boss\'s rules');
});

test('audit: a one-letter block word is dropped (it would block every company); jobs write routes check the phone lock', async () => {
  const { D1 } = makeDb(); const env = makeEnv(D1, { TOKEN_ENC_KEY: KEY } as any);
  const cfg = await saveAutoApply(env, { block: 'a, acme, x' });
  assert.deepEqual(cfg.block, ['acme']);
  const routes = readFileSync(new URL('../src/app/jobsroutes.ts', import.meta.url), 'utf8');
  for (const r of ["'/jobs/auto-apply'", "'/jobs/auto-apply/run'", "'/jobs/:id/note'", "'/jobs/:id/followup'", "'/jobs/sessions/save'"]) {
    const i = routes.lastIndexOf(`app.post(${r}`);
    assert.match(routes.slice(i, i + 400), /lockedReq/, r);
  }
});
