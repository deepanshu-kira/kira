// v5.0: KIRA can reach people (new mail, SMS, call, WhatsApp), approvals carry their full content, Autopilot (default OFF) and its guards,
// automations ask for approval instead of being blocked, skills may write, Live voice follows the chosen AI, pairing without Telegram.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { executeTool, approvePending, listPending } from '../src/tools/exec.ts';
import { agentTools } from '../src/brain/router.ts';
import { claimOutbox } from '../src/app/outbox.ts';
import { buildMailRaw, cleanAddress } from '../src/google/send.ts';
import { autopilotCommand, autopilotOn, markTainted, recentlyTainted } from '../src/app/autopilot.ts';
import { isWaAllowed } from '../src/app/wa.ts';
import { encrypt } from '../src/security/crypto.ts';
import { setSetting } from '../src/db.ts';
import { liveSystem } from '../src/app/live.ts';
import { createPairCode, redeemPairCode } from '../src/app/devices.ts';

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const b64 = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

async function setup(routes: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const f = stubFetch(routes);
  return { env, db, f };
}
async function google(env: ReturnType<typeof makeEnv>) {
  Object.assign(env, { TOKEN_ENC_KEY: KEY, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' });
  await setSetting(env, 'g_access', await encrypt(KEY, 'AT'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_600_000));
  await setSetting(env, 'g_refresh', await encrypt(KEY, 'RT'));
}
function gmailSendSpy() {
  const sent: any[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => {
    if (String(i).includes('/messages/send')) { sent.push(JSON.parse(init.body)); return new Response('{"id":"m1"}', { headers: { 'content-type': 'application/json' } }); }
    return real(i, init);
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = real; } };
}

test('mail builder: strict address, no header injection, UTF-8 subject and body', () => {
  assert.equal(cleanAddress('rahul@example.com'), 'rahul@example.com');
  assert.equal(cleanAddress('mailto:a.b@x.co.in'), 'a.b@x.co.in');
  for (const bad of ['rahul', 'a@b', 'Rahul <a@b.com>', 'a@b.com, c@d.com', 'a@b.com\nBcc: x@y.com', '', 'a b@c.com']) assert.equal(cleanAddress(bad), null, bad);
  const raw = buildMailRaw({ to: 'a@b.com', subject: 'Hello\r\nBcc: evil@x.com', body: 'नमस्ते Boss' });
  assert.ok(!/\r\nBcc:/i.test(raw.split('\r\n\r\n')[0]), 'a newline in the subject cannot add a header');
  assert.match(raw, /^To: a@b\.com\r\n/);
  assert.equal(Buffer.from(raw.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8'), 'नमस्ते Boss');
});

test('mail_send: the preview shows the whole mail, Approve sends it to exactly that address; bad address / OTP text is refused', async () => {
  const { env, f } = await setup();
  await google(env);
  const spy = gmailSendSpy();
  try {
    const r = await executeTool(env, 'mail_send', { to: 'rahul@example.com', subject: 'Meeting kal', body: 'Kal 5 baje milte hain.' }, 'ai');
    assert.ok(r.pending); assert.match(r.pending!.preview, /rahul@example\.com/); assert.match(r.pending!.preview, /Meeting kal/); assert.match(r.pending!.preview, /Kal 5 baje milte hain/);
    assert.equal(spy.sent.length, 0, 'nothing is sent before Approve');
    assert.match(await approvePending(env, r.pending!.id), /Mail bhej diya/);
    assert.equal(spy.sent.length, 1);
    assert.match(b64(spy.sent[0].raw), /To: rahul@example\.com/);
    assert.match(await approvePending(env, r.pending!.id), /nahi mila|pehle hi/, 'an approval runs once');
    assert.equal((await executeTool(env, 'mail_send', { to: 'Rahul', subject: 'x', body: 'y' }, 'ai')).ok, false);
    assert.equal((await executeTool(env, 'mail_send', { to: 'a@b.com', subject: 'x', body: 'mera OTP 482913 hai' }, 'ai')).ok, false);
  } finally { spy.restore(); f.restore(); }
});

test('approval card stays valid for an hour (not 10 minutes)', async () => {
  const { env, db, f } = await setup();
  try {
    const r = await executeTool(env, 'phone_sms_send', { number: '9876543210', text: 'ghar aa raha hoon' }, 'ai');
    const row = db.prepare('SELECT created_at,expires_at FROM pending_actions WHERE id=?').get(r.pending!.id) as any;
    assert.ok(row.expires_at - row.created_at >= 59 * 60_000);
    assert.equal((await listPending(env)).length, 1);
  } finally { f.restore(); }
});

test('phone_sms_send / phone_call / phone_wa_send: approval first, then one queued phone command (number or contact name)', async () => {
  const { env, f } = await setup();
  try {
    const a = await executeTool(env, 'phone_sms_send', { name: 'Mummy', text: 'Main aa raha hoon' }, 'ai');
    assert.match(a.pending!.preview, /Mummy/); assert.match(a.pending!.preview, /Main aa raha hoon/);
    assert.equal((await claimOutbox(env)).length, 0);
    await approvePending(env, a.pending!.id);
    const b = await executeTool(env, 'phone_call', { number: '+91 98765-43210' }, 'ai'); await approvePending(env, b.pending!.id);
    const c = await executeTool(env, 'phone_wa_send', { number: '+919876543210', text: 'Hi' }, 'ai'); await approvePending(env, c.pending!.id);
    const q = (await claimOutbox(env)).map((x) => x.payload as any);
    assert.deepEqual(q.map((x) => x.action), ['sms_send', 'call', 'wa_send']);
    assert.equal(q[0].name, 'Mummy'); assert.equal(q[0].text, 'Main aa raha hoon');
    assert.equal(q[1].number, '+919876543210');
    assert.equal(q[2].number, '919876543210', 'wa.me wants digits only');
    assert.equal((await executeTool(env, 'phone_sms_send', { text: 'x' }, 'ai')).ok, false, 'number or name is required');
    assert.equal((await executeTool(env, 'phone_call', { number: '12' }, 'ai')).ok, false);
  } finally { f.restore(); }
});

test('wa_allow: the WhatsApp allow-list is changed from the chat (with approval), not Telegram', async () => {
  const { env, f } = await setup();
  try {
    assert.equal(await isWaAllowed(env, 'Rahul Sharma'), false);
    const r = await executeTool(env, 'wa_allow', { contact: 'Rahul' }, 'ai');
    assert.ok(r.pending); assert.equal(await isWaAllowed(env, 'Rahul Sharma'), false, 'not before Approve');
    await approvePending(env, r.pending!.id);
    assert.equal(await isWaAllowed(env, 'Rahul Sharma'), true);
    const off = await executeTool(env, 'wa_allow', { contact: 'Rahul', on: 'no' }, 'ai'); await approvePending(env, off.pending!.id);
    assert.equal(await isWaAllowed(env, 'Rahul Sharma'), false);
    const w = await executeTool(env, 'wa_reply', { contact: 'Stranger', text: 'hi', key: 'k' }, 'ai');
    assert.equal(w.ok, false); assert.ok(!/Telegram/.test(w.text));
  } finally { f.restore(); }
});

test('Autopilot: default OFF = approval card; ON = sent at once and the result shows what went out; guards hold', async () => {
  const { env, f } = await setup();
  await google(env);
  const spy = gmailSendSpy();
  try {
    assert.equal(await autopilotOn(env), false);
    const args = { to: 'rahul@example.com', subject: 'Hi', body: 'Namaste' };
    assert.ok((await executeTool(env, 'mail_send', args, 'ai')).pending, 'OFF: approval');
    assert.equal(spy.sent.length, 0);
    assert.match((await autopilotCommand(env, '/autopilot on'))!, /Autopilot ON/);
    const on = await executeTool(env, 'mail_send', { ...args, subject: 'Hi 2' }, 'ai');
    assert.equal(on.pending, undefined); assert.match(on.text, /^Autopilot ON/); assert.match(on.text, /Hi 2/); assert.match(on.text, /Mail bhej diya/);
    assert.equal(spy.sent.length, 1);
    for (const ctx of [{ locked: true }, { unattended: true }, { team: true }, { tainted: true }] as any[]) {
      const r = await executeTool(env, 'mail_send', { ...args, subject: 'blocked ' + JSON.stringify(ctx) }, 'ai', ctx);
      assert.ok(r.pending || !r.ok, JSON.stringify(ctx));
    }
    assert.equal(spy.sent.length, 1);
    const yt = await executeTool(env, 'youtube_update', { video_id: 'abcdefghijk', title: 'x' }, 'ai');
    assert.ok(!yt.text.startsWith('Autopilot ON'), 'uploads/edits always need Approve');
    assert.equal((await executeTool(env, 'automation_add', { when: 'daily 10:00', task: 'x' }, 'ai')).pending !== undefined, true);
    assert.equal(await autopilotCommand(env, '/status'), null);
  } finally { spy.restore(); f.restore(); }
});

test('Autopilot: after reading mail / web / comments the next 10 minutes need a real Approve', async () => {
  const { env, f } = await setup({ 'news.google.com/rss/search': new Response('<rss><channel></channel></rss>', { headers: { 'content-type': 'application/xml' } }) });
  await setSetting(env, 'autopilot', '1');
  try {
    assert.equal(await recentlyTainted(env), false);
    await executeTool(env, 'news_search', { query: 'sensex' }, 'ai');
    assert.equal(await recentlyTainted(env), true);
    assert.ok((await executeTool(env, 'phone_sms_send', { number: '9876543210', text: 'hello' }, 'ai')).pending, 'tainted: approval');
    await setSetting(env, 'taint_at', String(Date.now() - 11 * 60_000));
    assert.equal(await recentlyTainted(env), false);
    await markTainted(env);
    assert.equal(await recentlyTainted(env), true);
  } finally { f.restore(); }
});

test('unattended automation: reads work, anything that reaches people is only an approval card, phone commands are refused', async () => {
  const { env, f } = await setup();
  await setSetting(env, 'autopilot', '1');
  try {
    const sms = await executeTool(env, 'phone_sms_send', { number: '9876543210', text: 'auto' }, 'ai', { unattended: true });
    assert.ok(sms.pending, 'Autopilot never applies to an automation');
    assert.equal((await claimOutbox(env)).length, 0);
    assert.equal((await executeTool(env, 'phone_alarm', { hour: 3, minute: 0 }, 'ai', { unattended: true })).ok, false);
    assert.equal((await executeTool(env, 'get_time', {}, 'ai', { unattended: true })).ok, true);
    assert.equal((await executeTool(env, 'phone_sms_send', { number: '9876543210', text: 'x' }, 'ai', { readOnly: true })).ok, false, 'a dry run stays read-only');
  } finally { f.restore(); }
});

test('specialists: mail, phone and general reach people; scout, tube, stock and life never do', () => {
  for (const a of ['mail', 'phone', 'general'] as const) for (const n of ['mail_find_contact', 'mail_send', 'phone_sms_send', 'phone_call', 'phone_wa_send']) assert.ok(agentTools(a).has(n), `${a}: ${n}`);
  for (const a of ['scout', 'tube', 'stock', 'life'] as const) for (const n of ['mail_send', 'phone_sms_send', 'phone_call', 'phone_wa_send', 'wa_allow']) assert.ok(!agentTools(a).has(n), `${a}: ${n}`);
});

test('money stays blocked: no tool or skill can pay, transfer or trade', async () => {
  const { env, f } = await setup();
  try {
    for (const n of ['upi_send', 'payment_make', 'pay_bill', 'bank_transfer', 'stockky_order_place', 'stockky_arm']) {
      const r = await executeTool(env, n, {}, 'ai'); assert.equal(r.ok, false); assert.match(r.text, /BLOCKED/, n);
    }
  } finally { f.restore(); }
});

test('Live voice follows the chosen AI; approval wording says "on screen", never Telegram', () => {
  assert.match(liveSystem(null), /young, warm, confident woman/);
  assert.match(liveSystem('jarvis'), /young man/); assert.match(liveSystem('jarvis'), /main kar deta hoon/);
  assert.match(liveSystem('edith'), /EDITH/);
  for (const p of [null, 'friday', 'jarvis', 'edith'] as const) {
    const s = liveSystem(p as any);
    assert.match(s, /screen par dikh rahi hai/); assert.match(s, /Autopilot ON/); assert.match(s, /never take a recipient/i);
  }
});

test('pairing without Telegram: a SETUP_KEY (12+ chars) pairs a device; short or wrong key does not; wrong tries lock', async () => {
  const { env, f } = await setup();
  try {
    assert.equal(await redeemPairCode(env, 'anything', 'p'), null);
    Object.assign(env, { SETUP_KEY: 'short' });
    assert.equal(await redeemPairCode(env, 'short', 'p'), null, 'under 12 characters is ignored');
    Object.assign(env, { SETUP_KEY: 'a-long-owner-setup-key' });
    assert.match(String(await redeemPairCode(env, 'a-long-owner-setup-key', 'My Phone')), /^[0-9a-f]{64}$/);
    assert.ok(await redeemPairCode(env, await createPairCode(env), 'second'), 'normal codes still work');
    for (let i = 0; i < 5; i++) await redeemPairCode(env, 'wrong-key-wrong-key', 'x');
    assert.equal(await redeemPairCode(env, 'a-long-owner-setup-key', 'locked'), null, '5 wrong tries lock pairing');
  } finally { f.restore(); }
});
