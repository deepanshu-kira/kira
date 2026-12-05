// v3.3 "smarter KIRA": polite/wake-word phrases, more no-AI shortcuts, follow-up aware routing, sturdier model replies, better fact search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { cleanUtterance, quickIntent } from '../src/brain/intents.ts';
import { routeAgent } from '../src/brain/router.ts';
import { parseModelJson } from '../src/brain/parse.ts';
import { handleText } from '../src/brain/agent.ts';
import { addFact, searchFacts } from '../src/memory/memory.ts';
import { flagCommand } from '../src/app/openvoice.ts';
import { setSetting } from '../src/db.ts';

const reply = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const say = (s: string) => reply({ say: s, tool: null, remember: [] });
const toolCall = (name: string, args: Record<string, unknown> = {}) => reply({ say: '', tool: { name, args }, remember: [] });

async function setup(gemini: unknown | ((u: string, body: string) => unknown) = say('theek hai')) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const bodies: string[] = [];
  const real = globalThis.fetch;
  const f = stubFetch({ generativelanguage: (u: string) => (typeof gemini === 'function' ? (gemini as any)(u) : gemini) });
  const stubbed = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('generateContent')) bodies.push(String(init?.body ?? '')); return stubbed(i, init); }) as typeof fetch;
  return { env, db, f, bodies, restore: () => { globalThis.fetch = real; } };
}
const aiCalls = (f: { calls: string[] }) => f.calls.filter((u) => u.includes('generativelanguage')).length;

test('cleanUtterance: wake words, politeness and Devanagari digits go; the sentence stays', () => {
  assert.equal(cleanUtterance('Hey Kira, zara mera portfolio dikhao please'), 'mera portfolio dikhao');
  assert.equal(cleanUtterance('किरा, कितने बजे हैं?'), 'कितने बजे हैं');
  assert.equal(cleanUtterance('kharcha २०० chai ji'), 'kharcha 200 chai');
  assert.equal(cleanUtterance('kira'), '');
  assert.equal(cleanUtterance('mujhe task report bhejna kal yaar!'), 'task report bhejna kal');
});

test('quickIntent: polite and wake-word phrasing reaches the same shortcut', () => {
  assert.deepEqual(quickIntent('Kira, zara mera portfolio dikhao please'), { kind: 'cmd', text: '/portfolio' });
  assert.deepEqual(quickIntent('hey kira reliance ka bhav batao'), { kind: 'cmd', text: '/quote RELIANCE' });
  assert.deepEqual(quickIntent('Kira, YouTube kholo'), { kind: 'tool', name: 'phone_open_app', args: { name: 'YouTube' } });
  assert.deepEqual(quickIntent('please mere tasks dikhao na'), { kind: 'cmd', text: '/tasks' });
  // fixed in v3.3: "reliance ka bhav batao" used to become /quote BATAO
  for (const [t, sym] of [['reliance ka bhav batao', 'RELIANCE'], ['tcs ka price dikhao', 'TCS'], ['price of infy', 'INFY'], ['quote tcs', 'TCS']]) assert.deepEqual(quickIntent(t), { kind: 'cmd', text: `/quote ${sym}` }, t);
  assert.equal(quickIntent('bhav batao'), null);
});

test('quickIntent: time, date and more "show me" shortcuts (plain code)', () => {
  for (const t of ['kitne baje hain', 'abhi kitne baje hain', 'what time is it', 'Kira, time kya hai', 'अभी कितने बजे हैं']) assert.deepEqual(quickIntent(t), { kind: 'tool', name: 'get_time', args: {} }, t);
  for (const t of ['aaj kya tareekh hai', 'aaj kaun sa din hai', "what's the date today", 'आज की तारीख क्या है']) assert.deepEqual(quickIntent(t), { kind: 'tool', name: 'get_time', args: {} }, t);
  const cmds: [string, string][] = [
    ['mere notes dikhao', '/notes'], ['notes', '/notes'], ['mere habits batao', '/habits'], ['habit status', '/habits'], ['mere goals dikhao', '/goals'],
    ['alerts dikhao', '/alerts'], ['mere rules dikhao', '/rules'], ['kharcha kitna hua', '/spent'], ['aaj ka kharcha dikhao', '/spent'], ['kitna kharcha hua', '/spent'],
    ['system status', '/status'], ['morning brief do', '/brief morning'], ['raat ka brief sunao', '/brief night'], ['brief weekly', '/brief weekly'],
  ];
  for (const [t, c] of cmds) assert.deepEqual(quickIntent(t), { kind: 'cmd', text: c }, t);
});

test('quickIntent: one organizer entry in a sentence, but only when the clear word comes first', () => {
  for (const t of ['kharcha 200 chai', 'Kira kharcha २०० chai please', 'task report bhejna kal', 'टास्क रिपोर्ट भेजना कल', 'habit water', 'note milk lena hai', 'idea ek naya reel', 'diary aaj ka din accha tha', 'mood 4 thaka hua']) assert.equal(quickIntent(t)?.kind, 'quick', t);
  // ordinary talk is never swallowed (it still goes to the AI)
  for (const t of ['task manager kya hota hai', 'task kaise banate hain?', 'kaam ho gaya', 'mera kaam kaisa chal raha hai', 'focus kaise badhaye', 'note', 'kharcha kam kaise karun', 'idea achha hai na tumhe kaisa laga', 'hello kira', 'mere tasks dikhao ki nahi']) assert.notEqual(quickIntent(t)?.kind, 'quick', t);
  assert.equal(quickIntent('/task report'), null);
});

test('routeAgent: a short follow-up stays with the previous specialist, an unrelated or long message does not', () => {
  assert.equal(routeAgent('aur uska target?'), 'general');
  assert.equal(routeAgent('aur uska target?', 'nifty ka bhav kya hai'), 'stock');
  assert.equal(routeAgent('kitna?', 'mera unread mail dikhao'), 'mail');
  assert.equal(routeAgent('mail dikhao', 'nifty ka bhav kya hai'), 'mail'); // its own keyword always wins
  assert.equal(routeAgent('main kal se bahut der tak soch raha hoon ki ab mujhe kya karna chahiye is baare mein tum kya kehti ho', 'nifty ka bhav'), 'general'); // too long to be a follow-up
  assert.equal(routeAgent('namaste', null), 'general');
});

test('parseModelJson: digs JSON out of prose, fixes trailing commas, never shows cut-off JSON', () => {
  assert.equal(parseModelJson('Sure! {"say":"Hello Boss","spoken":"नमस्ते","tool":null,"remember":[]} Hope that helps').say, 'Hello Boss');
  assert.equal(parseModelJson('{"say":"ok","tool":null,"remember":[],}').say, 'ok');
  assert.deepEqual(parseModelJson('```json\n{"say":"x","tool":{"name":"get_time","args":{}}}\n```').tool, { name: 'get_time', args: {} });
  const cut = parseModelJson('{"say":"Boss, aaj ka kaam ho gaya","spoken":"बॉस, आज का काम हो गया","tool":nu');
  assert.equal(cut.say, 'Boss, aaj ka kaam ho gaya'); assert.equal(cut.tool, null);
  assert.equal(parseModelJson('{"tool":{"name":"get_ti').say, ''); // raw JSON is never read out to Boss
  assert.equal(parseModelJson('Namaste Boss, kaise ho?').say, 'Namaste Boss, kaise ho?'); // plain text stays plain text
});

test('searchFacts: filler words do not drown the real keyword', async () => {
  const { env, restore } = await setup();
  try {
    await addFact(env, 'Boss ka birthday 12 March ko hai', 'fact', 'user');
    await addFact(env, 'Boss ko chai bahut pasand hai', 'fact', 'user');
    assert.match((await searchFacts(env, 'mera birthday kab hai', 3)).map((f) => f.text).join('|'), /12 March/);
    assert.deepEqual(await searchFacts(env, 'kya hai ye', 3), []); // only filler: nothing to search, no crash
  } finally { restore(); }
});

test('handleText: "kharcha 200 chai" is saved with NO AI call; a locked phone still allows it, but not private reads', async () => {
  const { env, db, f, restore } = await setup();
  try {
    const r = await handleText(env, 'app', 'Kira, kharcha 200 chai please');
    assert.match(r.text, /200/);
    assert.equal(aiCalls(f), 0);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM expenses').get() as any).n, 1);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM audit WHERE tool='quick_entry'").get() as any).n, 1);

    await flagCommand(env, '/voice_open off');
    assert.match((await handleText(env, 'app', 'kharcha 50 chai', { locked: true })).text, /50/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM expenses').get() as any).n, 2);
    for (const t of ['mere notes dikhao', 'mere goals dikhao', 'kharcha kitna hua', 'mere rules dikhao']) assert.match((await handleText(env, 'app', t, { locked: true })).text, /Phone lock hai/, t);
    assert.match((await handleText(env, 'app', 'kitne baje hain', { locked: true })).text, /\d/); // time is fine while locked
    assert.equal(aiCalls(f), 0);
  } finally { restore(); f.restore(); }
});

test('handleText: STOP mode blocks a voice entry; an unattended automation never writes through the shortcut', async () => {
  const { env, db, f, restore } = await setup(say('ok'));
  try {
    await setSetting(env, 'stop', '1');
    const r = await handleText(env, 'app', 'kharcha 99 chai');
    assert.match(r.text, /STOP/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM expenses').get() as any).n, 0);
    await setSetting(env, 'stop', '0');
    await handleText(env, 'auto', 'kharcha 99 chai', { readOnly: true }); // goes to the AI (L0 tools only), not the writer
    assert.equal((db.prepare('SELECT COUNT(*) n FROM expenses').get() as any).n, 0);
    assert.equal(aiCalls(f), 1);
  } finally { restore(); f.restore(); }
});

test('handleText: a short follow-up keeps the same specialist; an old topic does not stick', async () => {
  const { env, db, bodies, f, restore } = await setup(say('NIFTY 22000 par hai'));
  try {
    await handleText(env, 'app', 'nifty ka outlook kaisa lag raha hai market mein'); // not a shortcut phrase, so it reaches the AI
    assert.match(bodies[0], /STOCK agent/);
    await handleText(env, 'app', 'aur uska target?');
    assert.match(bodies[1], /STOCK agent/);
    db.exec('UPDATE messages SET ts = ts - 3600000'); // an hour later the topic is cold
    await handleText(env, 'app', 'aur uska target?');
    assert.match(bodies[2], /GENERAL agent/);
  } finally { restore(); f.restore(); }
});

test('handleText: a model that repeats the same tool call does not run it twice', async () => {
  let n = 0;
  const { env, db, f, restore } = await setup(() => (++n <= 2 ? toolCall('skill_capabilities') : say('Abhi time ho gaya hai Boss')));
  try {
    const r = await handleText(env, 'app', 'batao zara ye kya chal raha hai aaj');
    assert.match(r.text, /Abhi time ho gaya/);
    assert.equal(aiCalls(f), 3);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM audit WHERE tool='skill_capabilities' AND status='ok'").get() as any).n, 1);
  } finally { restore(); f.restore(); }
});
