// Dec 2026 round: everything by voice (no typed /commands), teammates, location, open app, voice approvals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { quickIntent, approvalWord } from '../src/brain/intents.ts';
import { agentTools, allAgentToolNames } from '../src/brain/router.ts';
import { getTool } from '../src/tools/registry.ts';
import { executeTool } from '../src/tools/exec.ts';
import { handleText } from '../src/brain/agent.ts';
import { setSetting, getSetting } from '../src/db.ts';
import { saveLocation, getLocation, locationLine } from '../src/lib/location.ts';
import { claimOutbox } from '../src/app/outbox.ts';
import { flagCommand } from '../src/app/openvoice.ts';
import { dashCommand } from '../src/app/cmd.ts';
import { handleUpdate } from '../src/telegram.ts';
import { appRoutes } from '../src/app/routes.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';

const reply = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

async function setup(routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k', ...extra } as any);
  await setSetting(env, 'quiet_start', 'off');
  const f = stubFetch({ 'nominatim.openstreetmap.org': { address: { suburb: 'Hazratganj', city: 'Lucknow', state: 'Uttar Pradesh' } }, ...routes });
  return { env, db, f };
}

test('quickIntent: voice phrases become commands/tools with no slash and no AI', () => {
  assert.deepEqual(quickIntent('mera portfolio dikhao'), { kind: 'cmd', text: '/portfolio' });
  assert.deepEqual(quickIntent('मेरा पोर्टफोलियो दिखाओ'), { kind: 'cmd', text: '/portfolio' });
  assert.deepEqual(quickIntent('demo portfolio'), { kind: 'cmd', text: '/portfolio demo' });
  assert.deepEqual(quickIntent('aaj ka pnl batao'), { kind: 'cmd', text: '/today' });
  assert.deepEqual(quickIntent('reliance ka bhav'), { kind: 'cmd', text: '/quote RELIANCE' });
  assert.deepEqual(quickIntent('main kahan hoon'), { kind: 'tool', name: 'my_location', args: {} });
  assert.deepEqual(quickIntent('mere tasks dikhao'), { kind: 'cmd', text: '/tasks' });
  assert.equal(quickIntent('portfolio mein rule laga do'), null);
  assert.equal(quickIntent('/portfolio'), null);
});

test('quickIntent: open app and navigation', () => {
  assert.deepEqual(quickIntent('open whatsapp'), { kind: 'tool', name: 'phone_open_app', args: { name: 'whatsapp' } });
  assert.deepEqual(quickIntent('YouTube kholo'), { kind: 'tool', name: 'phone_open_app', args: { name: 'YouTube' } });
  // v3.4: app names go to the phone in English, so the Devanagari name is converted
  assert.deepEqual(quickIntent('व्हाट्सएप खोलो'), { kind: 'tool', name: 'phone_open_app', args: { name: 'WhatsApp' } });
  assert.deepEqual(quickIntent('camera khol do'), { kind: 'tool', name: 'phone_open_app', args: { name: 'camera' } });
  assert.deepEqual(quickIntent('navigate to Hazratganj'), { kind: 'tool', name: 'phone_maps', args: { query: 'Hazratganj', navigate: 'yes' } });
  assert.deepEqual(quickIntent('Charbagh ka rasta dikhao'), { kind: 'tool', name: 'phone_maps', args: { query: 'Charbagh', navigate: 'yes' } });
  for (const t of ['torch chalu karo', 'alarm chalu karo', 'portfolio kholo', 'wifi chalu karo']) assert.equal((quickIntent(t) as any)?.name === 'phone_open_app', false, t);
});

test('approvalWord: only short, clear yes/no phrases', () => {
  for (const t of ['approve kar do', 'Approve', 'haan bhej do', 'haan kar do', 'theek hai bhej do', 'confirm']) assert.equal(approvalWord(t), 'approve', t);
  for (const t of ['reject', 'cancel kar do', 'mat bhejo', 'nahi reject karo']) assert.equal(approvalWord(t), 'reject', t);
  for (const t of ['haan', 'nahi', 'kal subah 6 baje alarm laga do', 'mail ka reply approve karne se pehle dikhao']) assert.equal(approvalWord(t), null, t);
});

test('team and location tools exist; only the coordinator calls teammates', () => {
  for (const n of ['run_command', 'team_ask', 'my_location', 'phone_maps']) assert.ok(getTool(n), n);
  for (const n of allAgentToolNames()) assert.ok(getTool(n), `unknown tool in router: ${n}`);
  assert.ok(agentTools('general').has('team_ask') && agentTools('general').has('phone_open_app') && agentTools('general').has('phone_maps'));
  for (const a of ['general', 'mail', 'stock', 'tube', 'phone', 'scout', 'life'] as const) assert.ok(agentTools(a).has('run_command') && agentTools(a).has('my_location'), a);
  assert.ok(!agentTools('stock').has('team_ask') && !agentTools('scout').has('team_ask'));
  assert.equal(getTool('phone_open_app')!.level, 'L3');
});

test('portfolio by voice: no AI call, and numbers are NOT stored in chat history', async () => {
  const { env, db, f } = await setup({ '/api/kira/portfolio': { positions: [], total: { value: 123456.78 } } }, { KIRA_READ_KEY: 'rk' });
  try {
    const r = await handleText(env, 'app', 'mera portfolio dikhao');
    assert.ok(r.text.length > 0 && r.pending.length === 0);
    assert.equal(f.calls.filter((u) => u.includes('generativelanguage')).length, 0);
    const rows = db.prepare("SELECT content FROM messages WHERE role='assistant'").all() as any[];
    assert.match(rows[0].content, /history mein save nahi/);
  } finally { f.restore(); }
});

test('voice_open default ON; OFF brings the strict lock policy back', async () => {
  const { env, f } = await setup();
  try {
    assert.equal((await executeTool(env, 'list_reminders', {}, 'ai', { locked: true })).ok, true);
    assert.match(String(await flagCommand(env, '/voice_open off')), /OFF/);
    const r = await executeTool(env, 'mail_unread', {}, 'ai', { locked: true });
    assert.equal(r.ok, false); assert.match(r.text, /lock/i);
    await flagCommand(env, '/voice_open on');
    assert.equal(await getSetting(env, 'voice_open'), '1');
  } finally { f.restore(); }
});

test('run_command: read-only commands run; writes and Boss\'s own switches are refused', async () => {
  const { env, f } = await setup();
  try {
    assert.equal((await executeTool(env, 'run_command', { command: '/status' }, 'ai')).ok, true);
    assert.equal((await executeTool(env, 'run_command', { command: 'reminders' }, 'ai')).ok, true);
    for (const c of ['/forget', '/rule', '/voice_open', '/portfolio_ai', '/backup', '/connect_google', '/revoke']) assert.equal((await executeTool(env, 'run_command', { command: c, args: 'on' }, 'ai')).ok, false, c);
    await setSetting(env, 'portfolio_ai', '0');
    assert.match((await executeTool(env, 'run_command', { command: '/portfolio' }, 'ai')).text, /portfolio_ai on/);
  } finally { f.restore(); }
});

test('team_ask: reaches the specialist; no chains; readOnly automation cannot write through a teammate', async () => {
  const { env, f } = await setup({ generateContent: () => reply({ say: 'FRIDAY ne dekha: Nifty flat hai.', tool: null, remember: [] }) });
  try {
    const r = await executeTool(env, 'team_ask', { who: 'friday', question: 'nifty kaisa hai' }, 'ai');
    assert.equal(r.ok, true); assert.match(r.text, /FRIDAY ka jawab: FRIDAY ne dekha/);
    assert.equal((await executeTool(env, 'team_ask', { who: 'nobody', question: 'x' }, 'ai')).ok, false);
    assert.equal((await executeTool(env, 'team_ask', { who: 'edith', question: 'x' }, 'ai', { team: true })).ok, false);
  } finally { f.restore(); }
  const { D1 } = makeDb();
  const g = stubFetch({ generateContent: () => reply({ say: '', tool: { name: 'phone_alarm', args: { hour: 6, minute: 0 } }, remember: [] }) });
  try {
    const env2 = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
    await executeTool(env2, 'team_ask', { who: 'phone', question: 'alarm laga' }, 'ai', { readOnly: true });
    assert.equal((await claimOutbox(env2)).length, 0);
  } finally { g.restore(); }
});

test('voice approval: single pending approved in plain code; two pending asks for a tap; locked refuses', async () => {
  const { env, db, f } = await setup();
  try {
    const p1 = await executeTool(env, 'phone_sms', { number: '9876543210', text: 'hi' }, 'ai');
    assert.ok(p1.pending);
    assert.match((await handleText(env, 'app', 'approve kar do', { locked: true })).text, /unlock/i);
    assert.equal((await claimOutbox(env)).length, 0);
    assert.match((await handleText(env, 'app', 'approve kar do')).text, /SMS draft bhej diya/);
    assert.equal(f.calls.filter((u) => u.includes('generativelanguage')).length, 0);
    assert.equal((await claimOutbox(env)).length, 1);
    await executeTool(env, 'phone_sms', { number: '9876543210', text: 'a' }, 'ai');
    await executeTool(env, 'phone_sms', { number: '9876543211', text: 'b' }, 'ai');
    assert.match((await handleText(env, 'app', 'haan bhej do')).text, /2 approvals pending/);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM pending_actions WHERE status='pending'").get() as any).n, 2);
  } finally { f.restore(); }
});

test('location: validated, looked up once, shown without coordinates, used by weather', async () => {
  const wx = { current: { temperature_2m: 18, apparent_temperature: 17, relative_humidity_2m: 60, wind_speed_10m: 5, weather_code: 0 }, daily: { temperature_2m_min: [9, 9, 9], temperature_2m_max: [22, 23, 23], precipitation_probability_max: [0, 0, 0] } };
  const { env, f } = await setup({ 'api.open-meteo.com': wx });
  try {
    assert.equal(await saveLocation(env, 0, 0), null);
    assert.equal(await saveLocation(env, 'abc', 5), null);
    assert.equal(await saveLocation(env, 95, 5), null);
    assert.equal(await saveLocation(env, null, null), null);
    assert.match((await executeTool(env, 'my_location', {}, 'ai')).text, /nahi mili/);
    const l = await saveLocation(env, 26.8467, 80.9462, 12);
    assert.equal(l!.place, 'Hazratganj, Lucknow, Uttar Pradesh');
    await saveLocation(env, 26.8468, 80.9463);
    assert.equal(f.calls.filter((u) => u.includes('nominatim')).length, 1);
    const line = (await locationLine(env))!;
    assert.match(line, /Hazratganj/); assert.ok(!line.includes('26.84'));
    const w = await executeTool(env, 'skill_weather', {}, 'ai');
    assert.match(w.text, /Lucknow/); assert.match(w.text, /18°C/);
    assert.equal(f.calls.filter((u) => u.includes('geocoding-api')).length, 0);
    assert.match((await dashCommand(env, '/location'))!.text, /Hazratganj/);
  } finally { f.restore(); }
});

test('location from Telegram (shared + live edits) is saved; backups never include it', async () => {
  const { env, f } = await setup();
  try {
    await handleUpdate(env, { update_id: 1, message: { chat: { id: 1 }, location: { latitude: 26.85, longitude: 80.95 } } });
    assert.ok(f.sent.at(-1)!.text.includes('Location mil gayi'));
    const n = f.sent.length;
    await handleUpdate(env, { update_id: 2, edited_message: { chat: { id: 1 }, location: { latitude: 26.86, longitude: 80.96 } } });
    assert.equal(f.sent.length, n);
    assert.equal((await getLocation(env))!.lat, 26.86);
    const { buildBackup } = await import('../src/app/backup.ts');
    assert.ok(!JSON.stringify(await buildBackup(env)).includes('26.86'));
  } finally { f.restore(); }
});

test('HTTP: /app/location and /app/chat carry the phone fix', async () => {
  const { env, f } = await setup({ '/api/kira/portfolio': { positions: [], total: { value: 1 } } }, { KIRA_READ_KEY: 'rk' });
  try {
    const token = (await redeemPairCode(env, await createPairCode(env), 'phone'))!;
    const call = (path: string, method: string, body?: unknown) => appRoutes.request(path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, env);
    assert.equal((await call('/location', 'POST', { lat: 'x', lon: 1 })).status, 400);
    const r = await call('/location', 'POST', { lat: 26.8467, lon: 80.9462, acc: 20 });
    assert.equal(r.status, 200); assert.equal((await r.json() as any).place, 'Hazratganj, Lucknow, Uttar Pradesh');
    await call('/chat', 'POST', { text: 'mera portfolio', lat: 26.9, lon: 81.0, acc: 5 });
    assert.equal((await getLocation(env))!.lat, 26.9);
    assert.equal((await appRoutes.request('/location', { method: 'GET' }, env)).status, 401);
  } finally { f.restore(); }
});

test('run_command: Boss can DO things by voice (task, spend, note) but not touch rules, switches or money; automations stay read-only', async () => {
  const { env, f } = await setup();
  try {
  const r = await executeTool(env, 'run_command', { command: '/task', args: 'doodh lana' }, 'ai');
  assert.equal(r.ok, true); assert.match(r.text, /doodh/i);
  assert.match((await executeTool(env, 'run_command', { command: '/tasks' }, 'ai')).text, /doodh/i);
  assert.equal((await executeTool(env, 'run_command', { command: '/spend', args: '200 chai' }, 'ai')).ok, true);
  assert.match((await executeTool(env, 'run_command', { command: '/spent' }, 'ai')).text, /200/);
  for (const c of ['/rule', '/rule_del', '/forget', '/voice_open', '/portfolio_ai', '/brief_real', '/backup', '/connect_google', '/disconnect_google', '/revoke', '/wa']) assert.equal((await executeTool(env, 'run_command', { command: c, args: 'on' }, 'ai')).ok, false, c);
  const ro = await executeTool(env, 'run_command', { command: '/task', args: 'chori ka kaam' }, 'ai', { readOnly: true });
  assert.equal(ro.ok, false);
  assert.ok(!/chori/.test((await executeTool(env, 'run_command', { command: '/tasks' }, 'ai')).text));
  assert.equal((await executeTool(env, 'run_command', { command: '/tasks' }, 'ai', { readOnly: true })).ok, true);
  } finally { f.restore(); }
});

test('Telegram: a voice note is transcribed and handled like typed text; a bill photo becomes a draft', async () => {
  const { env, f } = await setup({ generativelanguage: reply('mere tasks dikhao') });
  const inner = globalThis.fetch;
  const media = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.includes('/getFile')) return new Response(JSON.stringify({ ok: true, result: { file_path: 'voice/a.oga' } }));
    if (url.includes('/file/bot')) return new Response(new Uint8Array([1, 2, 3, 4]));
    return inner(input, init);
  }) as typeof fetch;
  globalThis.fetch = media;
  try {
    await executeTool(env, 'run_command', { command: '/task', args: 'doodh lana' }, 'ai');
    await handleUpdate(env, { update_id: 10, message: { chat: { id: 1 }, voice: { file_id: 'v1', duration: 3, mime_type: 'audio/ogg' } } });
    const texts = f.sent.map((x) => x.text);
    assert.ok(texts.some((t) => t.startsWith('🎤 mere tasks dikhao')), 'echoes what it heard');
    assert.ok(texts.some((t) => /doodh/i.test(t)), 'then runs it like typed text');
    const geminiBody = JSON.stringify(f.calls.filter((u) => /generativelanguage/.test(u)));
    assert.ok(geminiBody.length > 0);
    // too long: refused without any download or AI call
    const calls = f.calls.length;
    await handleUpdate(env, { update_id: 11, message: { chat: { id: 1 }, voice: { file_id: 'v2', duration: 900 } } });
    assert.match(f.sent.at(-1)!.text, /lamba/);
    assert.ok(f.calls.slice(calls).every((u) => u.includes('/sendMessage')), 'only a reply was sent, nothing downloaded');
    // other media: polite answer
    await handleUpdate(env, { update_id: 12, message: { chat: { id: 1 }, sticker: { file_id: 's' } } });
    assert.match(f.sent.at(-1)!.text, /voice message|bill/);
    // a photo that is not a bill
    await handleUpdate(env, { update_id: 13, message: { chat: { id: 1 }, photo: [{ file_id: 'p', file_size: 1000 }], caption: 'sunset' } });
    assert.match(f.sent.at(-1)!.text, /bill/);
  } finally { globalThis.fetch = inner; f.restore(); }
});
