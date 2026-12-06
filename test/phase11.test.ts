// Phase 11: specialist agents, automations, studio, health monitor, weekly review, skills. Real schema on SQLite, scripted fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { AGENTS, agentTools, allAgentToolNames, routeAgent } from '../src/brain/router.ts';
import { getTool, toolCatalog } from '../src/tools/registry.ts';
import { executeTool } from '../src/tools/exec.ts';
import { handleText } from '../src/brain/agent.ts';
import { addAutomation, claimDueAutomation, deleteAutomation, describeAuto, listAutomations, parseWhen } from '../src/friday/automations.ts';
import { fridayTick } from '../src/friday/tick.ts';
import { istParts } from '../src/friday/schedule.ts';
import { healthReport } from '../src/app/health.ts';
import { weeklyReview } from '../src/friday/briefs.ts';
import { checkSkills, skillTools } from '../src/skills/index.ts';
import { handleUpdate } from '../src/telegram.ts';
import { approvePending } from '../src/tools/exec.ts';
import { claimOutbox } from '../src/app/outbox.ts';
import { setSetting, bumpUsage } from '../src/db.ts';
import { fetchReadable } from '../src/ai/share.ts';

const at = (day: string, hh: number, mm: number) => Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
const SUN = '2026-12-06';
const reply = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const say = (s: string) => reply({ say: s, tool: null, remember: [] });

async function setup(routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k', ...extra } as any);
  await setSetting(env, 'quiet_start', 'off');
  return { env, db, f: stubFetch(routes) };
}
function capture() {
  const bodies: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('generateContent')) bodies.push(String(init?.body ?? '')); return real(i, init); }) as typeof fetch;
  return { bodies, restore: () => { globalThis.fetch = real; } };
}

test('router: keywords pick the specialist, small talk stays general', () => {
  const cases: [string, string][] = [
    ['mera unread mail dikhao', 'mail'], ['kal calendar mein kya hai', 'mail'], ['nifty ka bhav kya hai', 'stock'], ['watchlist dikhao', 'stock'],
    ['channel ke naye comments batao', 'tube'], ['video ke liye script likho', 'tube'], ['6 baje alarm laga do', 'phone'], ['torch on karo', 'phone'],
    ['aaj ki khabar batao', 'scout'], ['https://example.com/a padho', 'scout'], ['namaste', 'general'], ['mera favorite rang yaad rakhna', 'general'],
  ];
  for (const [text, want] of cases) assert.equal(routeAgent(text), want, text);
});

test('specialists: every tool name exists; scout can only read; mail has no phone tools; skills live under general only', () => {
  for (const n of allAgentToolNames()) assert.ok(getTool(n), `unknown tool in router: ${n}`);
  for (const n of agentTools('scout')) assert.equal(getTool(n)!.level === 'L0' || ['set_reminder', 'save_note'].includes(n), true, `scout tool ${n} must not change anything outside KIRA`);
  assert.ok(!agentTools('scout').has('mail_send_reply') && !agentTools('scout').has('phone_sms') && !agentTools('scout').has('youtube_reply'));
  // v5.0: reaching people is one family (mail, phone, general see all of it); scout, tube, stock and life never do
  assert.ok(!agentTools('mail').has('phone_alarm'));
  for (const a of ['mail', 'phone', 'general'] as const) for (const n of ['mail_send', 'mail_send_reply', 'phone_sms_send', 'phone_wa_send', 'phone_call']) assert.ok(agentTools(a).has(n), `${a} should see ${n}`);
  for (const a of ['scout', 'tube', 'stock', 'life'] as const) for (const n of ['mail_send', 'phone_sms_send', 'phone_wa_send', 'phone_call']) assert.ok(!agentTools(a).has(n), `${a} must not see ${n}`);
  assert.ok(agentTools('general').has('skill_coin_flip') && !agentTools('mail').has('skill_coin_flip'));
  for (const a of AGENTS) assert.ok(agentTools(a).has('get_time'));
  assert.ok(!toolCatalog(agentTools('mail')).includes('phone_alarm') && toolCatalog(agentTools('phone')).includes('phone_alarm'));
});

test('executor: a specialist cannot call a tool outside its list; automations (readOnly) run only L0', async () => {
  const { env, db, f } = await setup();
  try {
    const wrong = await executeTool(env, 'phone_alarm', { hour: 6, minute: 0 }, 'ai', { allow: agentTools('mail') });
    assert.equal(wrong.ok, false); assert.match(wrong.text, /allowed nahi/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM outbox').get() as any).n, 0);
    assert.equal((await executeTool(env, 'phone_alarm', { hour: 6, minute: 0 }, 'ai', { allow: agentTools('phone') })).ok, true);
    assert.equal((await executeTool(env, 'get_time', {}, 'ai', { readOnly: true })).ok, true);
    assert.match((await executeTool(env, 'save_note', { text: 'x y z' }, 'ai', { readOnly: true })).text, /sirf padhne/);
    assert.match((await executeTool(env, 'phone_sms', { number: '9876543210', text: 'hi' }, 'ai', { readOnly: true })).text, /sirf padhne/);
  } finally { f.restore(); }
});

test('agent: the system prompt shows only the routed specialist tools', async () => {
  const { env, f } = await setup({ generativelanguage: say('theek hai') });
  const cap = capture();
  try {
    await handleText(env, 't1', 'mera unread mail dikhao');
    assert.match(cap.bodies[0], /MAIL agent/); assert.match(cap.bodies[0], /mail_unread/); assert.ok(!/phone_alarm|stock_quote/.test(cap.bodies[0]));
    await handleText(env, 't2', 'aaj ki khabar batao');
    assert.match(cap.bodies[1], /SCOUT agent/); assert.ok(!/mail_send_reply|phone_sms/.test(cap.bodies[1]));
  } finally { cap.restore(); f.restore(); }
});

test('automations: strict schedule parsing, limit, delete', async () => {
  assert.deepEqual(parseWhen('daily 08:30'), { kind: 'daily', dow: null, slot: 510 });
  assert.deepEqual(parseWhen('Weekly  Sunday 9:00'), { kind: 'weekly', dow: 0, slot: 540 });
  for (const bad of ['', 'sunday 09:00', 'weekly noday 09:00', 'daily 25:00', 'daily 8', 'every day 08:30', 'weekly sunday 09:61']) assert.equal(parseWhen(bad), null, bad);
  const { env, f } = await setup();
  try {
    await assert.rejects(() => addAutomation(env, 'whenever', 'channel report bhejna'), /Samay/);
    await assert.rejects(() => addAutomation(env, 'daily 08:30', 'x'), /saaf/);
    const a = await addAutomation(env, 'weekly sunday 09:00', 'YouTube channel ka haal batao');
    assert.match(a.text, /har Ravivar 9:00 AM/);
    for (let i = 1; i < 10; i++) await addAutomation(env, 'daily 07:00', `kaam number ${i} ka report`);
    await assert.rejects(() => addAutomation(env, 'daily 07:00', 'gyarahva kaam hai ye'), /Max 10/);
    assert.equal(await deleteAutomation(env, a.id), true); assert.equal(await deleteAutomation(env, a.id), false);
    assert.equal((await listAutomations(env)).length, 9);
    assert.equal(describeAuto({ kind: 'daily', dow: null, slot: 450 }), 'roz 7:30 AM');
  } finally { f.restore(); }
});

test('automation tool: needs approval, preview says read-only; claim window, weekday and once per day', async () => {
  const { env, f } = await setup();
  try {
    const r = await executeTool(env, 'automation_add', { when: 'weekly sunday 09:00', task: 'channel ka haal batao' }, 'ai');
    assert.ok(r.pending); assert.match(r.pending!.preview, /approval maangegi/);
    assert.equal((await listAutomations(env)).length, 0);
    assert.match(await approvePending(env, r.pending!.id), /Automation lag gayi/);
    assert.equal((await executeTool(env, 'automation_add', { when: 'soon', task: 'channel ka haal batao' }, 'ai')).ok, false);
    const p = (min: number, day = SUN, dow = 0) => ({ day, dow, min });
    assert.equal(await claimDueAutomation(env, p(8 * 60 + 59)), null, 'too early');
    assert.equal(await claimDueAutomation(env, p(9 * 60 + 41)), null, 'more than 40 minutes late');
    assert.equal(await claimDueAutomation(env, p(9 * 60 + 5, '2026-12-07', 1)), null, 'wrong weekday');
    assert.ok(await claimDueAutomation(env, p(9 * 60 + 5)));
    assert.equal(await claimDueAutomation(env, p(9 * 60 + 10)), null, 'once per day');
    assert.ok(await claimDueAutomation(env, p(9 * 60 + 5, '2026-12-13')), 'next week again');
  } finally { f.restore(); }
});

test('tick: an automation runs on a non-mail tick, read-only, once; a hostile tool request inside it is refused', async () => {
  let n = 0;
  const { env, db, f } = await setup({
    generativelanguage: (_u: string) => (++n === 1
      ? reply({ say: '', tool: { name: 'phone_alarm', args: { hour: 3, minute: 0 } }, remember: [] })   // e.g. injected by a web page
      : say('Channel theek chal raha hai.')),
  });
  try {
    await addAutomation(env, 'daily 10:00', 'channel ka haal batao');
    assert.ok(!(await fridayTick(env, at(SUN, 10, 0))).includes('automation'), 'minute 600 is a mail tick: the automation waits');
    assert.deepEqual(await fridayTick(env, at(SUN, 10, 5)), ['automation']);
    assert.ok(f.sent.some((s) => /Automation: channel ka haal batao/.test(s.text) && /theek chal raha hai/.test(s.text)));
    assert.equal((await claimOutbox(env)).length, 0, 'no phone command may come out of an automation');
    assert.ok((db.prepare("SELECT COUNT(*) n FROM audit WHERE tool='phone_alarm' AND status IN ('readonly','wrong-agent')").get() as any).n >= 1);
    assert.deepEqual(await fridayTick(env, at(SUN, 10, 10)), [], 'already ran today');
  } finally { f.restore(); }
});

test('health: connection, quota, failed job, errors and stale backup become plain warnings', async () => {
  const { env, db, f } = await setup({}, { AI_DAILY_CAP: '10' });
  try {
    let h = await healthReport(env);
    assert.ok(h.problems.some((p) => /Google connect nahi/.test(p)));
    assert.ok(!h.problems.some((p) => /Backup/.test(p)), 'a fresh install is not nagged about backups');
    for (let i = 0; i < 9; i++) await bumpUsage(env, 'gemini');
    db.prepare("INSERT INTO job_runs(job,day,ts,status) VALUES('morning',?,?,'failed')").run(istParts().day, Date.now());
    db.prepare("INSERT INTO audit(ts,tool,level,status,detail) VALUES(?,?,?,?,?)").run(Date.now(), 'mail_read', 'L0', 'error', 'boom');
    for (let i = 0; i < 20; i++) db.prepare("INSERT INTO facts(category,text,norm,source,created_at,last_used) VALUES('fact',?,?,'user',1,1)").run(`fact ${i}`, `fact ${i}`);
    h = await healthReport(env);
    const now1 = h.problems.join('\n');
    assert.match(now1, /Gemini ki aaj ki limit 90%/); assert.match(now1, /mail_read x1/); assert.match(now1, /Aaj ye jobs fail hui: morning/);
    assert.ok(h.lines.some((l) => /Yaadein: 20\/4000/.test(l)));
    assert.match(now1, /Backup 9 din/, '20+ memories and no backup ever: warn');
    db.prepare("INSERT INTO audit(ts,tool,level,status,detail) VALUES(?,?,?,?,?)").run(Date.now(), 'backup', 'L0', 'ok', '');
    assert.ok(!(await healthReport(env)).problems.join('\n').includes('Backup'), 'fresh backup: no warning');
    h = await healthReport(env, Date.now() + 10 * 86_400_000);
    assert.match(h.problems.join('\n'), /Backup 9 din/);
  } finally { f.restore(); }
});

test('weekly review: counts from KIRA\'s own records, no AI call', async () => {
  const { env, db, f } = await setup();
  try {
    const now = Date.now();
    for (const s of ['approved-ok', 'approved-ok', 'rejected']) db.prepare("INSERT INTO audit(ts,tool,level,status,detail) VALUES(?,?,?,?,?)").run(now - 1000, 't', 'L2', s, '');
    db.prepare("INSERT INTO meetings(ts,title,summary,actions) VALUES(?,?,?,?)").run(now - 1000, 'm', 's', '[]');
    await bumpUsage(env, 'gemini');
    const t = await weeklyReview(env, now);
    assert.match(t, /2 manzoor, 1 naamanzoor/); assert.match(t, /Meetings: 1/); assert.match(t, /Gemini 1,/);
    assert.equal(f.calls.filter((u) => /generativelanguage/.test(u)).length, 0);
  } finally { f.restore(); }
});

test('studio: ideas/script clamp their inputs, plan validates dates and lists upcoming first', async () => {
  const { env, f } = await setup({ generativelanguage: reply('1. Idea ek\n2. Idea do') });
  const cap = capture();
  try {
    assert.match((await executeTool(env, 'studio_ideas', { topic: 'SIP', count: 99 }, 'ai')).text, /Idea ek/);
    assert.match(cap.bodies[0], /N=10/);
    await executeTool(env, 'studio_script', { topic: 'SIP', minutes: 99 }, 'ai');
    assert.match(cap.bodies[1], /15 minutes/);
    assert.equal((await executeTool(env, 'studio_plan_add', { title: 'SIP video', day: '31/12/2026' }, 'ai')).ok, false);
    await executeTool(env, 'studio_plan_add', { title: 'Baad ka video', day: '2099-01-01' }, 'ai');
    await executeTool(env, 'studio_plan_add', { title: 'Pehle ka video', day: '2098-01-01' }, 'ai');
    await executeTool(env, 'studio_plan_add', { title: 'Bina tareekh', day: '' }, 'ai');
    await executeTool(env, 'studio_plan_add', { title: 'Purana', day: '2001-01-01' }, 'ai');
    const list = (await executeTool(env, 'studio_plan_list', {}, 'ai')).text.split('\n');
    assert.deepEqual(list.map((l) => l.split(': ')[1]), ['Pehle ka video', 'Baad ka video', 'Bina tareekh']);
  } finally { cap.restore(); f.restore(); }
});

test('scout: news search formats headlines as untrusted; read_url refuses local addresses', async () => {
  const rss = `<rss><channel><item><title>Sensex upar - Mint</title><link>https://news.google.com/rss/articles/X</link><pubDate>Mon, 07 Dec 2026 04:00:00 GMT</pubDate><source url="https://livemint.com">Mint</source></item></channel></rss>`;
  const { env, f } = await setup({ 'news.google.com/rss/search': new Response(rss, { headers: { 'content-type': 'application/xml' } }) });
  try {
    const r = await executeTool(env, 'news_search', { query: 'Sensex "hack" <b>' }, 'ai');
    assert.match(r.text, /untrusted data/); assert.match(r.text, /Sensex upar/);
    assert.ok(f.calls.some((u) => /news\.google\.com\/rss\/search\?q=Sensex/.test(u) && !/%3C|%22/.test(u)), 'quotes and tags are stripped from the query');
    const bad = await executeTool(env, 'read_url', { url: 'https://192.168.1.1/admin' }, 'ai');
    assert.equal(bad.ok, false); assert.match(bad.text, /address nahi/);
    await assert.rejects(() => fetchReadable('http://example.com'), /https/);
  } finally { f.restore(); }
});

test('skills: the gate rejects bad names, powerful levels and duplicates; the example works', async () => {
  const mk = (name: string, level: any) => ({ name, level, description: 'x', schema: {}, run: async () => 'ok' });
  assert.throws(() => checkSkills([mk('coin', 'L0')]), /skill_/);
  assert.throws(() => checkSkills([mk('skill_x', 'L9')]), /level must be/);
  assert.doesNotThrow(() => checkSkills([mk('skill_x', 'L2')]), 'v5.0: skills may use approval (L2)');
  assert.doesNotThrow(() => checkSkills([mk('skill_x', 'L3')]));
  assert.throws(() => checkSkills([mk('skill_upi_send', 'L2')]), /money/);
  assert.throws(() => checkSkills([mk('skill_bank_x', 'L3')]), /money/);
  assert.doesNotThrow(() => checkSkills([mk('skill_password', 'L0')]), 'a read-only helper with such a word is fine');
  assert.throws(() => checkSkills([mk('skill_x', 'L0'), mk('skill_x', 'L1')]), /duplicate/);
  assert.ok(skillTools.length >= 50);
  const { env, f } = await setup();
  try { assert.match((await executeTool(env, 'skill_coin_flip', {}, 'ai')).text, /Heads|Tails/); } finally { f.restore(); }
});

test('telegram: /health and /automations', async () => {
  const { env, f } = await setup();
  let uid = 500;
  const sayTo = async (t: string) => { f.sent.length = 0; await handleUpdate(env, { update_id: ++uid, message: { chat: { id: 1 }, text: t } }); return f.sent.map((s) => s.text).join('\n'); };
  try {
    assert.match(await sayTo('/health'), /Google: NAHI jura[\s\S]*Google connect nahi hai/);
    assert.match(await sayTo('/automations'), /Koi automation nahi/);
    await addAutomation(env, 'daily 07:30', 'subah ka market haal batao');
    assert.match(await sayTo('/automations'), /#1 roz 7:30 AM: subah ka market haal/);
  } finally { f.restore(); }
});
