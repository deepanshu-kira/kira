// Phases 5-9 (Worker side): pairing, push, lock policy, phone commands, WhatsApp, approved writes, meetings, backup.
// Real schema.sql on SQLite, scripted fetch. The HTTP routes (Hono) are NOT exercised here: Hono is not installed in the sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { createPairCode, redeemPairCode, authDevice, revokeDevice, listDevices } from '../src/app/devices.ts';
import { pushToDevices, signJwt } from '../src/app/push.ts';
import { claimOutbox, finishOutbox } from '../src/app/outbox.ts';
import { incomingWhatsApp, waAllow } from '../src/app/wa.ts';
import { executeTool, approvePending } from '../src/tools/exec.ts';
import { proactive, pushLabel } from '../src/friday/notify.ts';
import { buildBackup, restoreBackup } from '../src/app/backup.ts';
import { parseSummary, saveMeeting } from '../src/app/meeting.ts';
import { buildReplyRaw, emailOf } from '../src/google/send.ts';
import { fridayTick } from '../src/friday/tick.ts';
import { handleUpdate } from '../src/telegram.ts';
import { encrypt } from '../src/security/crypto.ts';
import { setSetting } from '../src/db.ts';
import { pickDueJob } from '../src/friday/schedule.ts';

const at = (day: string, hh: number, mm: number) => Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

async function setup(routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, extra as any);
  await setSetting(env, 'quiet_start', 'off');
  const f = stubFetch(routes);
  return { env, db, f };
}
/** Pretend Google is connected (an access token that does not expire soon). */
async function google(env: ReturnType<typeof makeEnv>) {
  Object.assign(env, { TOKEN_ENC_KEY: KEY, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' });
  await setSetting(env, 'g_access', await encrypt(KEY, 'AT'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_600_000));
  await setSetting(env, 'g_refresh', await encrypt(KEY, 'RT'));
}
async function fcmAccount() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
  return { sa: { client_email: 'svc@p.iam', private_key: pem, project_id: 'proj' }, pub: kp.publicKey };
}

test('pairing: code works once, wrong codes lock it, revoke kills the token', async () => {
  const { env, f } = await setup();
  try {
    const code = await createPairCode(env);
    assert.match(code, /^[0-9A-Z]{8}$/);
    const token = await redeemPairCode(env, code.toLowerCase(), 'My Phone!');
    assert.match(token!, /^[0-9a-f]{64}$/);
    assert.equal(await redeemPairCode(env, code, 'again'), null, 'code is single use');
    const id = await authDevice(env, `Bearer ${token}`);
    assert.ok(id);
    assert.equal(await authDevice(env, 'Bearer ' + 'a'.repeat(64)), null);
    assert.equal(await authDevice(env, undefined), null);
    const [d] = await listDevices(env);
    assert.equal(d.name, 'My Phone');           // punctuation stripped
    assert.equal(await revokeDevice(env, d.id), true);
    assert.equal(await authDevice(env, `Bearer ${token}`), null);

    const good = await createPairCode(env);
    for (let i = 0; i < 5; i++) assert.equal(await redeemPairCode(env, 'WRONG123', 'x'), null);
    assert.equal(await redeemPairCode(env, good, 'x'), null, 'locked after 5 wrong codes, even for the right one');
  } finally { f.restore(); }
});

test('pairing: an expired code is refused', async () => {
  const { env, db, f } = await setup();
  try {
    const code = await createPairCode(env);
    db.exec('UPDATE pair_codes SET expires_at = 1');
    assert.equal(await redeemPairCode(env, code, 'x'), null);
  } finally { f.restore(); }
});

test('FCM: signed JWT verifies, push goes to devices, dead tokens are dropped, no secret = no calls', async () => {
  const { sa, pub } = await fcmAccount();
  const { env, db, f } = await setup({
    'oauth2.googleapis.com/token': { access_token: 'ya29', expires_in: 3600 },
    'fcm.googleapis.com/v1/projects/proj/messages:send': {},
  }, { FCM_SERVICE_ACCOUNT: JSON.stringify(sa) });
  try {
    const jwt = await signJwt(sa, 1_800_000_000);
    const [h, c, s] = jwt.split('.');
    const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
    assert.ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pub, sig, new TextEncoder().encode(`${h}.${c}`)));
    assert.equal(JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/'))).scope, 'https://www.googleapis.com/auth/firebase.messaging');

    const token = (await redeemPairCode(env, await createPairCode(env), 'p'))!;
    const dev = (await authDevice(env, `Bearer ${token}`))!;
    db.prepare('INSERT INTO device_push(token_hash,fcm_token,ts) VALUES(?,?,?)').run(dev, 'T'.repeat(30), 1);
    assert.equal(await pushToDevices(env, { title: 'KIRA', body: 'hi' }), 1);
    assert.ok(f.calls.some((u) => u.includes('messages:send')));

    const { env: e2, f: f2 } = await setup({}, {});
    try { assert.equal(await pushToDevices(e2, { title: 'x' }), 0); assert.equal(f2.calls.length, 0); } finally { f2.restore(); }
  } finally { f.restore(); }
});

test('FCM: a 404 from Google removes that push token', async () => {
  const { sa } = await fcmAccount();
  const { env, db, f } = await setup({
    'oauth2.googleapis.com/token': { access_token: 'ya29', expires_in: 3600 },
    'messages:send': new Response('gone', { status: 404 }),
  }, { FCM_SERVICE_ACCOUNT: JSON.stringify({ ...sa, client_email: 'other@p.iam' }) });
  try {
    const dev = (await authDevice(env, `Bearer ${(await redeemPairCode(env, await createPairCode(env), 'p'))!}`))!;
    db.prepare('INSERT INTO device_push(token_hash,fcm_token,ts) VALUES(?,?,?)').run(dev, 'T'.repeat(30), 1);
    assert.equal(await pushToDevices(env, { title: 'x' }), 0);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM device_push').get() as any).n, 0);
  } finally { f.restore(); }
});

test('proactive: lock-screen push carries only a label, the app feed keeps the text (capped at 30)', async () => {
  const { sa } = await fcmAccount();
  let body = '';
  const { env, db, f } = await setup({
    'oauth2.googleapis.com/token': { access_token: 'ya29', expires_in: 3600 },
    'messages:send': (u: string) => { void u; return {}; },
  }, { FCM_SERVICE_ACCOUNT: JSON.stringify({ ...sa, client_email: 'third@p.iam' }) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('messages:send')) body += init.body; return realFetch(i, init); }) as typeof fetch;
  try {
    const dev = (await authDevice(env, `Bearer ${(await redeemPairCode(env, await createPairCode(env), 'p'))!}`))!;
    db.prepare('INSERT INTO device_push(token_hash,fcm_token,ts) VALUES(?,?,?)').run(dev, 'T'.repeat(30), 1);
    await proactive(env, 'mail', 'Naya mail: HDFC Bank salary credited 55,000', 'normal');
    assert.ok(body.includes('Naya important mail aaya.'));
    assert.ok(!/HDFC|55,000/.test(body), 'content must not travel through FCM');
    assert.match((db.prepare('SELECT text FROM feed').get() as any).text, /HDFC/);
    for (let i = 0; i < 40; i++) await proactive(env, 'rules', `alert ${i}`, 'normal');
    assert.equal((db.prepare('SELECT COUNT(*) n FROM feed').get() as any).n, 31 - 1 + 0 || 30);
    assert.equal(pushLabel('reminder', 'Reminder, Boss: doodh lana'), 'doodh lana');
  } finally { globalThis.fetch = realFetch; f.restore(); }
});

test('lock policy: locked phone may set an alarm but not read mail or approve-type actions', async () => {
  const { env, db, f } = await setup();
  await setSetting(env, 'voice_open', '0'); // strict lock policy = Boss's voice_open switch OFF
  try {
    const r = await executeTool(env, 'mail_unread', {}, 'ai', { locked: true });
    assert.equal(r.ok, false); assert.match(r.text, /lock/i);
    const d = await executeTool(env, 'phone_dial', { number: '9876543210' }, 'ai', { locked: true });
    assert.equal(d.pending, undefined); assert.equal(d.ok, false);
    const a = await executeTool(env, 'phone_alarm', { hour: 6, minute: 30, label: 'gym' }, 'ai', { locked: true });
    assert.equal(a.ok, true);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM outbox WHERE status='queued'").get() as any).n, 1);
  } finally { f.restore(); }
});

test('phone tools: validated; dial/SMS/WhatsApp need approval and run once; outbox is claimed once and expires', async () => {
  const { env, db, f } = await setup();
  try {
    assert.equal((await executeTool(env, 'phone_alarm', { hour: 25, minute: 0 }, 'ai')).ok, false);
    assert.equal((await executeTool(env, 'phone_timer', { seconds: 0 }, 'ai')).ok, false);
    assert.equal((await executeTool(env, 'phone_torch', { state: 'maybe' }, 'ai')).ok, false);
    const bad = await executeTool(env, 'phone_sms', { number: 'abc', text: 'hi' }, 'ai');
    assert.equal(bad.ok, false);

    const sms = await executeTool(env, 'phone_sms', { number: '+91 98765-43210', text: 'aa raha hoon' }, 'ai');
    assert.ok(sms.pending); assert.match(sms.pending!.preview, /\+919876543210/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM outbox').get() as any).n, 0, 'nothing is sent before approval');
    await approvePending(env, sms.pending!.id);
    assert.match(await approvePending(env, sms.pending!.id), /nahi mila|expire|chal chuka/);
    const items = await claimOutbox(env);
    assert.equal(items.length, 1);
    assert.deepEqual((items[0].payload as any), { action: 'sms', number: '+919876543210', text: 'aa raha hoon' });
    assert.equal((await claimOutbox(env)).length, 0, 'each command is handed out once');
    await finishOutbox(env, items[0].id, true, 'ok');
    assert.equal((db.prepare('SELECT status FROM outbox').get() as any).status, 'done');

    await executeTool(env, 'phone_torch', { state: 'on' }, 'ai');
    db.exec('UPDATE outbox SET created_at = 1 WHERE status = \'queued\'');
    assert.equal((await claimOutbox(env)).length, 0, 'old commands expire');
  } finally { f.restore(); }
});

test('WhatsApp: allow-list, sensitive text, short read-aloud, reply needs approval and an allowed contact', async () => {
  const { env, db, f } = await setup({ generativelanguage: { candidates: [{ content: { parts: [{ text: 'Ram kal milna chahta hai.' }] } }] } }, { GEMINI_API_KEY: 'k' });
  try {
    assert.deepEqual(await incomingWhatsApp(env, 'Ram', 'hi'), { ignore: true, reason: 'not_allowed', name: 'Ram' });
    await waAllow(env, '  RAM ', true);
    assert.match((await incomingWhatsApp(env, 'ram', 'kal 5 baje milte hain'))!.say!, /ram ne likha: kal 5 baje/i);
    const otp = await incomingWhatsApp(env, 'Ram', 'Your OTP is 482913, do not share');
    assert.match(otp.say!, /sensitive/); assert.ok(!/482913/.test(otp.say!));
    const long = await incomingWhatsApp(env, 'Ram', 'x'.repeat(300));
    assert.match(long.say!, /Ram kal milna/);

    const no = await executeTool(env, 'wa_reply', { contact: 'Shyam', text: 'ok', key: 'k1' }, 'owner');
    assert.equal(no.ok, false); assert.match(no.text, /allowed list/);
    const yes = await executeTool(env, 'wa_reply', { contact: 'Ram', text: 'theek hai', key: '0|com.whatsapp|1' }, 'owner');
    assert.ok(yes.pending); assert.match(yes.pending!.preview, /theek hai/);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM outbox').get() as any).n, 0);
    await approvePending(env, yes.pending!.id);
    assert.equal((await claimOutbox(env))[0].kind, 'phone');
  } finally { f.restore(); }
});

test('send.ts: recipient parsing, header injection and non-ASCII subjects', () => {
  assert.equal(emailOf('Ram <ram@x.com>'), 'ram@x.com');
  assert.equal(emailOf('ram@x.com'), 'ram@x.com');
  assert.equal(emailOf('evil <a@b.c>, other <d@e.f>'), 'a@b.c');
  assert.equal(emailOf('no address'), null);
  const raw = buildReplyRaw({ to: 'ram@x.com\r\nBcc: spy@x.com', subject: 'Namaste दोस्त\r\nX: y', body: 'ठीक है', inReplyTo: '<m1@x>', references: '<m0@x>' });
  assert.ok(!/\r\nBcc:/i.test(raw) && !/\r\nX: y/.test(raw), 'CR/LF in headers cannot add headers');
  assert.match(raw, /Subject: =\?UTF-8\?B\?/); assert.match(raw, /In-Reply-To: <m1@x>\r\nReferences: <m0@x> <m1@x>/);
  assert.match(buildReplyRaw({ to: 'a@b.c', subject: 'Re: hi', body: 'x' }), /Subject: Re: hi\r\n/);
});

const META = (subject: string, from: string, extra: Record<string, string> = {}) => ({
  id: 'm123abc', threadId: 't1', snippet: 'hello',
  payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Message-ID', value: '<orig@x>' }, ...Object.entries(extra).map(([name, value]) => ({ name, value }))] },
});

test('mail_send_reply: exact preview, recipient fixed to the sender, sensitive mail/body refused, sends only after approval', async () => {
  let sentBody: any = null;
  const { env, f } = await setup({
    'messages/send': (_u: string) => ({ id: 'sent1' }),
    'messages/m123abc': META('Invoice', 'Ram <ram@x.com>', { 'Reply-To': 'Accounts <acc@x.com>' }),
    'messages/otp999': META('Your OTP code', 'bank@x.com'),
  });
  await google(env);
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('/messages/send')) sentBody = JSON.parse(init.body); return real(i, init); }) as typeof fetch;
  try {
    const r = await executeTool(env, 'mail_send_reply', { mail_id: 'm123abc', body: 'Kal bhej dunga.', to: 'attacker@evil.com' }, 'ai');
    assert.ok(r.pending);
    assert.match(r.pending!.preview, /Kisko: acc@x\.com/); assert.match(r.pending!.preview, /Kal bhej dunga\./);
    assert.ok(!/attacker/.test(r.pending!.preview), 'the model cannot choose the recipient');
    assert.equal(sentBody, null, 'nothing sent before approval');
    assert.match(await approvePending(env, r.pending!.id), /Reply bhej diya \(acc@x\.com\)/);
    const raw = Buffer.from(sentBody.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
    assert.match(raw, /^To: acc@x\.com\r\n/); assert.match(raw, /Subject: Re: Invoice/);
    assert.equal(sentBody.threadId, 't1');

    const blocked = await executeTool(env, 'mail_send_reply', { mail_id: 'otp999', body: 'ok' }, 'ai');
    assert.equal(blocked.ok, false); assert.match(blocked.text, /sensitive/);
    const code = await executeTool(env, 'mail_send_reply', { mail_id: 'm123abc', body: 'mera OTP 123456 hai' }, 'ai');
    assert.equal(code.ok, false);
  } finally { globalThis.fetch = real; f.restore(); }
});

test('calendar_create and youtube_reply: previews, approval, quota, and a clear message when write scope is missing', async () => {
  let cal: any = null, yt: any = null;
  const { env, f } = await setup({
    'calendars/primary/events': (_u: string) => ({ htmlLink: 'https://cal/e1' }),
    '/youtube/v3/comments?part=snippet&id=': { items: [{ snippet: { authorDisplayName: 'Fan', textOriginal: 'Great video!' } }] },
    '/youtube/v3/comments?part=snippet': { id: 'r1' },
  });
  await google(env);
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => {
    const u = String(i);
    if (u.includes('calendars/primary/events')) cal = JSON.parse(init.body);
    if (u.endsWith('/comments?part=snippet')) yt = JSON.parse(init.body);
    return real(i, init);
  }) as typeof fetch;
  const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 19_800_000).toISOString().slice(0, 10); // IST date n days from now (v5.14.6: the event must not be in the past)
  try {
    assert.equal((await executeTool(env, 'calendar_create', { title: 'x', start: 'kal' }, 'ai')).ok, false);
    assert.equal((await executeTool(env, 'calendar_create', { title: 'x', start: `${day(2)}T16:00:00+05:30`, end: `${day(2)}T15:00:00+05:30` }, 'ai')).ok, false);
    const c = await executeTool(env, 'calendar_create', { title: 'Meeting', start: `${day(2)}T16:00:00+05:30` }, 'ai');
    assert.ok(c.pending); assert.match(c.pending!.preview, /kisi ko invitation nahi/);
    assert.equal(cal, null);
    assert.match(await approvePending(env, c.pending!.id), /Event bana diya: Meeting/);
    assert.equal(cal.start.timeZone, 'Asia/Kolkata'); assert.equal(Date.parse(cal.end.dateTime) - Date.parse(cal.start.dateTime), 3_600_000);
    assert.equal(cal.attendees, undefined);

    const y = await executeTool(env, 'youtube_reply', { comment_id: 'UgxABCDEFGHIJ', text: 'Shukriya!' }, 'ai');
    assert.ok(y.pending); assert.match(y.pending!.preview, /Great video!/);
    await approvePending(env, y.pending!.id);
    assert.deepEqual(yt, { snippet: { parentId: 'UgxABCDEFGHIJ', textOriginal: 'Shukriya!' } });
    const used = (await env.DB.prepare("SELECT calls FROM ai_usage WHERE provider='ytq_units'").first<{ calls: number }>())!.calls;
    assert.equal(used, 51);

    globalThis.fetch = (async (i: any) => (String(i).includes('calendars') ? new Response('{"error":{"message":"Request had insufficient authentication scopes."}}', { status: 403 }) : real(i))) as typeof fetch;
    const c2 = await executeTool(env, 'calendar_create', { title: 'Late', start: `${day(3)}T10:00:00+05:30` }, 'ai');
    assert.match(await approvePending(env, c2.pending!.id), /Google jodo/);
  } finally { globalThis.fetch = real; f.restore(); }
});

test('meeting: summary parsing, transcript is redacted and not stored, AI outage is handled', async () => {
  assert.deepEqual(parseSummary('noise {"summary":" Done. ","actions":["a","","b"]} tail'), { summary: 'Done.', actions: ['a', 'b'] });
  assert.equal(parseSummary('no json'), null);
  let seen = '';
  const { env, db, f } = await setup({ generativelanguage: (_u: string) => ({ candidates: [{ content: { parts: [{ text: '{"summary":"Budget par baat hui.","actions":["Ram: report bhejega"]}' }] } }] }) }, { GEMINI_API_KEY: 'k' });
  const real = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('generativelanguage')) seen += init.body; return real(i, init); }) as typeof fetch;
  try {
    const m = await saveMeeting(env, 'Budget call', 'Ram bola ki report bhejega. Mera OTP code 556677 hai. ' + 'baat '.repeat(20));
    assert.equal(m.summary, 'Budget par baat hui.'); assert.deepEqual(m.actions, ['Ram: report bhejega']);
    assert.ok(!seen.includes('556677'), 'OTP must be masked before the AI sees it');
    const row = db.prepare('SELECT * FROM meetings').get() as any;
    assert.ok(!JSON.stringify(row).includes('556677') && !row.summary.includes('Ram bola ki report'));
  } finally { globalThis.fetch = real; f.restore(); }
  const { env: e2, f: f2 } = await setup();
  try { const m2 = await saveMeeting(e2, '', 'x'.repeat(100)); assert.match(m2.summary, /AI abhi available nahi/); } finally { f2.restore(); }
});

test('backup: no secrets, restore adds what is missing, rejects junk, ignores non-whitelisted settings', async () => {
  const { env, db, f } = await setup();
  try {
    db.prepare("INSERT INTO facts(category,text,norm,source,created_at,last_used) VALUES('fact','Boss ko chai pasand hai','boss ko chai pasand hai','user',1,1)").run();
    db.prepare("INSERT INTO watchlist(symbol,added_at) VALUES('TCS',1)").run();
    db.prepare("INSERT INTO rules(kind,scope,value,once,created_at) VALUES('fall','watchlist',3,0,1)").run();
    await setSetting(env, 'g_refresh', 'SECRET-TOKEN'); await setSetting(env, 'quiet_start', '22:00'); await setSetting(env, 'wa_allow', 'ram');
    const b = await buildBackup(env);
    const text = JSON.stringify(b);
    assert.ok(!text.includes('SECRET-TOKEN') && !text.includes('g_refresh'));
    assert.match(text, /chai pasand/); assert.match(text, /22:00/);

    const { env: e2, db: d2, f: f2 } = await setup();
    try {
      const hostile = { ...b, settings: [...(b.settings as any[]), { key: 'stop', value: '1' }, { key: 'g_refresh', value: 'evil' }] };
      await restoreBackup(e2, JSON.parse(JSON.stringify(hostile)));
      assert.equal((d2.prepare('SELECT COUNT(*) n FROM facts').get() as any).n, 1);
      assert.equal((d2.prepare("SELECT COUNT(*) n FROM facts_fts WHERE facts_fts MATCH 'chai'").get() as any).n, 1, 'restored facts are searchable by keyword');
      assert.equal((d2.prepare("SELECT value FROM settings WHERE key='wa_allow'").get() as any).value, 'ram');
      assert.equal(d2.prepare("SELECT value FROM settings WHERE key IN ('stop','g_refresh')").all().length, 0);
      await restoreBackup(e2, JSON.parse(text));                       // twice = no duplicates
      assert.equal((d2.prepare('SELECT COUNT(*) n FROM facts').get() as any).n, 1);
      assert.equal((d2.prepare('SELECT COUNT(*) n FROM rules').get() as any).n, 1);
      await assert.rejects(() => restoreBackup(e2, { app: 'other' }), /KIRA ka backup nahi/);
    } finally { f2.restore(); }
  } finally { f.restore(); }
});

test('weekly backup job: Sunday 03:30 sends one file, never on other days, never twice', async () => {
  const { env, f } = await setup();
  try {
    const SUN = '2026-12-06';
    assert.equal(pickDueJob({ day: SUN, dow: 0, min: 210 }, new Set(), {}, new Set(['housekeeping']))?.job.name, 'backup');
    assert.equal(pickDueJob({ day: '2026-12-07', dow: 1, min: 210 }, new Set(), {}, new Set(['housekeeping', 'ytlab'])), null);
    await fridayTick(env, at(SUN, 3, 35));
    assert.equal(f.sent.filter((s) => /\[document\] KIRA backup/.test(s.text)).length, 1);
    await fridayTick(env, at(SUN, 3, 40));
    assert.equal(f.sent.filter((s) => /\[document\]/.test(s.text)).length, 1);
  } finally { f.restore(); }
});

test('telegram: /pair /devices /revoke /wa; /watchlist is not swallowed by /wa', async () => {
  const { env, f } = await setup({ '/api/watchlist': { symbols: ['TCS'] } });
  let uid = 100;
  const say = async (t: string) => { f.sent.length = 0; await handleUpdate(env, { update_id: ++uid, message: { chat: { id: 1 }, text: t } }); return f.sent.map((s) => s.text).join('\n'); };
  try {
    const p = await say('/pair');
    const code = /\n\n([0-9A-Z]{8})\n/.exec(p)![1];
    const token = await redeemPairCode(env, code, 'Pixel');
    assert.ok(token);
    const dev = await say('/devices'); assert.match(dev, /Pixel/);
    const id = /^([0-9a-f]{6}) \|/m.exec(dev)![1];
    assert.match(await say(`/revoke ${id}`), /hata diya/);
    assert.equal(await authDevice(env, `Bearer ${token}`), null);
    assert.match(await say('/wa allow Ram Kumar'), /ram kumar/);
    assert.match(await say('/wa list'), /ram kumar/);
    assert.match(await say('/watchlist'), /TCS/);
  } finally { f.restore(); }
});
