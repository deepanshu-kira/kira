import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv } from './helpers.ts';
import { applyResume, cleanProfile, detectSkills, EMPTY, estimateYears, guessProfile, isReady, loadProfile, missingQuestions, profileView, saveEdits, toSearchProfile, clearProfile } from '../src/jobs/profile.ts';
import { kindOf, processResume, resumeText } from '../src/jobs/resume.ts';
import { jobsCommand } from '../src/jobs/commands.ts';
import { SKILLS_CATALOG } from '../src/jobs/skills.ts';

const DOCX = 'UEsDBBQAAAAIAIRykF0rhCYSBgAAAAQAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLOp0LcDAFBLAwQUAAAACACEcpBdFj25ybUAAAAAAQAAEQAAAHdvcmQvZG9jdW1lbnQueG1sbY/dasJAFIRfZYiXlvy0tjaSn7biXS8seYJ1c6iL2ZPlJJqNTy9bKELpzTcwDMxMUXvb4UIymJ7LKIvTqK6KadP2+myJR3jb8bCZyshHwT/07RzUBUjAWO3FzArNUYlVRRKcQPmh+xv+UPpE3GLH34aJBJMZj1hhJiUDyDsSQ6wJhrFdPKD5+kRDciGB4hbv17NQDBcq38gr6zqKdW+xzDPkr+uXZ6yeHrP0nx3J7/rkfq+6AVBLAQIUAxQAAAAIAIRykF0rhCYSBgAAAAQAAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAgAhHKQXRY9ucm1AAAAAAEAABEAAAAAAAAAAAAAAIABNwAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAACAAIAgAAAABsBAAAAAA==';
const setup = () => { const { D1, db } = makeDb(); db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('quiet_start','off')").run(); return { env: makeEnv(D1) }; };
const TXT = 'Priya Sharma\nBackend Engineer\nEmail: priya@example.com Phone: +91 98765 43210\nlinkedin.com/in/priya\nSkills: C#, SQL Server, Azure, Docker\n4 years of experience building APIs in .NET.';

test('cleanProfile: only known keys, safe values, partial stays partial', () => {
  const p = cleanProfile({ name: '  A\n B ', email: 'bad', work_mode: 'REMOTE', experience_years: '3.26', roles: 'a, b, a', evil: 1, __proto__: { x: 1 } });
  assert.equal(p.name, 'A B'); assert.equal(p.email, ''); assert.equal(p.work_mode, 'remote');
  assert.equal(p.experience_years, 3.3); assert.deepEqual(p.roles, ['a', 'b']);
  assert.ok(!('evil' in p) && !('skills' in p));
  assert.equal(cleanProfile({ experience_years: 99 }).experience_years, null);
  assert.equal(cleanProfile({ work_mode: 'moon' }).work_mode, '');
  assert.deepEqual(cleanProfile('x'), {});
});

test('missingQuestions / isReady / toSearchProfile', () => {
  assert.ok(!isReady(EMPTY));
  assert.deepEqual(missingQuestions(EMPTY).filter((q) => q.required).map((q) => q.key), ['roles', 'locations', 'skills', 'experience_years']);
  const p = { ...EMPTY, roles: ['Backend Engineer'], locations: ['Noida'], skills: ['C#', 'SQL'], experience_years: 3 };
  assert.ok(isReady(p));
  const s = toSearchProfile(p);
  assert.match(s, /roles: Backend Engineer/); assert.match(s, /locations: Noida/); assert.match(s, /skills: C#, SQL/); assert.match(s, /experience_years: 3/);
  assert.ok(missingQuestions(p).some((q) => q.key === 'expected_ctc' && !q.required));
});

test('offline guesses: email, phone, links, skills, years', () => {
  const g = guessProfile(TXT);
  assert.equal(g.email, 'priya@example.com'); assert.ok(g.skills!.map((s) => s.toLowerCase()).includes('azure'));
  assert.equal(g.experience_years, 4); assert.match(g.linkedin ?? '', /linkedin\.com\/in\/priya/);
  assert.ok(detectSkills('I know Python and docker').length >= 2);
  assert.equal(estimateYears('no numbers here'), null);
});

test('saveEdits wins over later resumes; applyResume fills only the rest; clear works', async () => {
  const { env } = setup();
  await applyResume(env, { name: 'a.txt', text: TXT }, { name: 'AI Name', roles: ['Dev'], skills: ['C#'] });
  await saveEdits(env, { name: 'My Name', expected_ctc: '18 LPA' });
  const s = await applyResume(env, { name: 'b.txt', text: TXT }, { name: 'Other', roles: ['Lead'], expected_ctc: '5 LPA' });
  assert.equal(s.profile.name, 'My Name'); assert.equal(s.profile.expected_ctc, '18 LPA'); assert.deepEqual(s.profile.roles, ['Lead']);
  assert.ok(s.edited.includes('name'));
  const v = await profileView(env);
  assert.equal(v.resume?.name, 'b.txt'); assert.equal(v.ready, false);
  await clearProfile(env);
  assert.equal((await loadProfile(env)).profile.name, '');
});

test('resume files: kinds, txt, docx, pdf (injected), refusals', async () => {
  const { env } = setup();
  assert.equal(kindOf('cv.PDF'), 'pdf'); assert.equal(kindOf('cv.docx'), 'docx'); assert.equal(kindOf('cv.doc'), 'doc'); assert.equal(kindOf('x.bin'), 'unknown');
  assert.match(await resumeText(env, { name: 'cv.txt', text: TXT }), /Priya/);
  const d = await resumeText(env, { name: 'cv.docx', b64: DOCX });
  assert.match(d, /Priya Sharma/); assert.match(d, /Azure/);
  assert.match(await resumeText(env, { name: 'cv.pdf', b64: Buffer.from('%PDF-1.4 x').toString('base64') }, { pdf: async () => TXT }), /Backend/);
  await assert.rejects(resumeText(env, { name: 'cv.doc', b64: 'AAAA' }), /DOCX/);
  await assert.rejects(resumeText(env, { name: 'cv.txt', text: 'tiny' }), /text/);
  await assert.rejects(resumeText(env, { name: 'cv.pdf', b64: Buffer.from('%PDF').toString('base64') }, { pdf: async () => { throw new Error('boom'); } }), /PDF abhi/);
});

test('processResume: AI result merged with offline guess; offline when AI down', async () => {
  const { env } = setup();
  const ai = await processResume(env, { name: 'cv.txt', text: TXT }, { ai: async () => ({ roles: ['Backend Engineer'], locations: ['Noida'], skills: ['C#'], experience_years: 4 }) });
  assert.equal(ai.method, 'ai'); assert.equal(ai.stored.profile.email, 'priya@example.com');
  assert.ok(ai.stored.profile.skills.includes('C#') && ai.stored.profile.skills.some((s) => /azure/i.test(s)));
  assert.ok(isReady(ai.stored.profile));
  const off = await processResume(env, { name: 'cv2.txt', text: TXT }, { ai: async () => { throw new Error('down'); } });
  assert.equal(off.method, 'offline'); assert.equal(off.stored.profile.experience_years, 4);
});

test('/jobs profile command: summary, missing, set, bad key', async () => {
  const { env } = setup();
  const send = async (t: string) => String(await jobsCommand(env, '/jobs ' + t));
  assert.match(await send('profile'), /khali|resume/i);
  assert.match(await send('profile set expected_ctc 18 LPA'), /18 LPA/);
  assert.equal((await loadProfile(env)).profile.expected_ctc, '18 LPA');
  assert.match(await send('profile set nonsense 1'), /Aise likho/);
  assert.match(await send('profile set __proto__ 1'), /Aise likho/);
});

test('skills.ts matches jobs/skills_catalog.py', () => {
  const py = readFileSync(new URL('../jobs/skills_catalog.py', import.meta.url), 'utf8');
  for (const s of SKILLS_CATALOG) assert.ok(py.toLowerCase().includes(s.toLowerCase().replace(/"/g, '')), 'missing in python: ' + s);
});
