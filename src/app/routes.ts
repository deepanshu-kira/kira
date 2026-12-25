import { addDoc, deleteDoc, listDocs } from '../memory/docs.ts';
import { deleteResult, listResults, loadFile, markSeen, MAX_FILE_BYTES as RESULT_MAX_FILE, ResultRefusal, saveAnswer, saveFile, unseenCount } from './results.ts';
import { syncOffline } from './offline.ts';
import { Hono } from 'hono';
import type { Env } from '../types.ts';
import { audit, getSetting, getUsage, isStopped, setSetting } from '../db.ts';
import { ytUnitsUsed } from '../google/ytquota.ts';
import { authDevice, createPairCode, listDevices, pairLockLeftMs, redeemPairCode, revokeDevice } from './devices.ts';
import { dashCommand, DASH_HELP } from './cmd.ts';
import { aiProblems, aiStatus, quotaPressure, setEnabled, setOrder, testProvider } from '../ai/provider.ts';
import { claimOutbox, finishOutbox } from './outbox.ts';
import { incomingWhatsApp, waAllow, waList } from './wa.ts';
import { saveMeeting } from './meeting.ts';
import { buildBackup, restoreBackup } from './backup.ts';
import { handleText } from '../brain/agent.ts';
import { approvePending, listPending, rejectPending, executeTool } from '../tools/exec.ts';
import { addFact, deleteFact, listFacts } from '../memory/memory.ts';
import { unreadMails } from '../google/gmail.ts';
import { friendlyError } from '../tools/errors.ts';
import { mintLiveToken, liveTool } from './live.ts';
import { parsePick, synthesize, voiceStatus } from './tts.ts';
import { edgeLastError } from './edge.ts';
import { healthReport } from './health.ts';
import { askAboutMedia } from '../ai/vision.ts';
import { summarizeShared } from '../ai/share.ts';
import { AIUnavailable } from '../ai/provider.ts';
import { stockCommand } from '../stockky/commands.ts';
import { getQuiet, describeQuiet } from '../friday/notify.ts';
import { disconnect as googleDisconnect, isConnected, startConnect, writeEnabled } from '../google/client.ts';
import { AUTOPILOT_HELP, autopilotOn, setAutopilot } from './autopilot.ts';
import { flagOn } from './openvoice.ts';
import { formatIST, istDateKey } from '../lib/time.ts';
import { lifeSnapshot, todayBrief } from '../life/digest.ts';
import { addExpense, addExpenseSplit, addTask, completeTask, deleteExpense, deleteJournal, deleteLedger, deletePersonId, deleteTask, logHabit } from '../life/store.ts';
import { parseAmount, validDay } from '../life/logic.ts';
import { expensesCsv, addDated, addNote, deleteDated, deleteNote, editDated, editNote, findNotes, pinNote, pomoStart, pomoStop } from '../life/extras.ts';
import { quickEntry } from '../life/quick.ts';
import { readBill, holdBill, billSummary } from '../ai/bill.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { ackOps, dayView, loadFit, pendingOps, saveFit } from '../fitness/store.ts';
import { progressText, todayText, weekText } from '../fitness/format.ts';
import { addCustom, logFood, logWater, logWeight, markTask, nudgeSetting, setNudge } from '../fitness/actions.ts';
import { fmtSlot } from '../life/logic.ts';
import { istParts } from '../friday/schedule.ts';
import { saveLocation, savePhoneFix, getLocation } from '../lib/location.ts';
import { parsePersona } from '../brain/persona.ts';
import { evalHistory, judgeAnswer } from './judge.ts';
import { turnEventToSse } from './sse.ts';
import { mountYoutube } from './ytroutes.ts';
import { mountInstagram } from './igroutes.ts';
import { mountGrowth } from '../growth/routes.ts';
import { mountVoice } from './voiceprefs.ts';
import { mountJobs, mountShorts } from './jobsroutes.ts';
import { addFeedback, deleteFeedback, evalExport, feedbackCounts, listFeedback, setFeedbackStatus } from './feedback.ts';

type Vars = { Bindings: Env; Variables: { dev: string } };
export const appRoutes = new Hono<Vars>();

const LOCKED_MSG = 'Phone lock hai. Unlock karke dobara try karo.';
const AI_DOWN = 'AI abhi available nahi hai, thodi der baad try karo.';
const json = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) ?? {};
/** The phone says it is locked: query ?locked=1 or header x-kira-locked: 1 (GET/DELETE routes have no body). Private data waits for unlock. */
const isLockedReq = (c: any): boolean => c.req.query('locked') === '1' || c.req.header('x-kira-locked') === '1';
/** "KIRA STOP" / "KIRA START" typed or spoken in the app chat (the app does not need Telegram for the kill switch). Null for any other text. */
async function killSwitchText(env: Env, text: string): Promise<string | null> {
  const t = text.trim().toUpperCase();
  if (t !== 'KIRA STOP' && t !== 'KIRA START') return null;
  const on = t === 'KIRA STOP';
  await setSetting(env, 'stop', on ? '1' : '0'); await audit(env, 'kill_switch', 'L0', on ? 'stop-chat' : 'start-chat');
  return on ? 'STOP. Saari automation band. Chalu karne ke liye yahan "KIRA START" likho.' : 'Wapas online, Boss.';
}

// Pairing is the only route without a device token. It is rate-limited inside redeemPairCode (5 wrong codes lock it for 10 minutes).
appRoutes.post('/pair', async (c) => {
  const b = await json(c);
  // v5.8.3: a lock after 5 wrong codes is told apart from a wrong code (it refuses even the right code, which looked like "code galat")
  const ip = c.req.header('cf-connecting-ip') ?? '';
  const left = await pairLockLeftMs(c.env, ip);
  if (left > 0) return c.json({ error: `Pairing ${Math.ceil(left / 60_000)} minute ke liye band hai (5 galat code). Telegram mein /pair bhejo: naya code band hua pairing wapas khol deta hai.`, reason: 'locked' }, 429);
  const token = await redeemPairCode(c.env, String(b.code ?? ''), String(b.name ?? 'phone'), ip);
  return token ? c.json({ token }) : c.json({ error: 'code galat ya 10 minute se purana hai (ek code ek baar hi chalta hai). Telegram mein /pair se naya code lo.', reason: 'wrong' }, 403);
});

appRoutes.use('*', async (c, next) => {
  const dev = await authDevice(c.env, c.req.header('authorization'));
  if (!dev) return c.json({ error: 'unauthorized' }, 401);
  c.set('dev', dev);
  await next();
});

appRoutes.get('/state', async (c) => {
  const env = c.env;
  const [reminders, stopped, autopilot, quiet, connected, gemini, groq, pressure, ytUnits, pending, aiNote] = await Promise.all([
    env.DB.prepare('SELECT id,text,due_at FROM reminders WHERE done=0 ORDER BY due_at LIMIT 5').all<{ id: number; text: string; due_at: number }>(),
    isStopped(env), autopilotOn(env), getQuiet(env), isConnected(env),
    getUsage(env, 'gemini'), getUsage(env, 'groq'), quotaPressure(env), ytUnitsUsed(env), listPending(env),
    aiProblems(env).catch(() => ({ down: false, problems: [] as { text: string }[] })),
  ]);
  // v5.8: three short lines for the app's home banner (next task, today's spending, next reminder). Failure of any one just leaves it out.
  const brief = await Promise.all([
    env.DB.prepare('SELECT title FROM tasks WHERE done=0 ORDER BY prio, COALESCE(due_day,\'9999\'), id LIMIT 1').first<{ title: string }>().catch(() => null),
    env.DB.prepare('SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE day=?').bind(istDateKey()).first<{ s: number }>().catch(() => null),
  ]);
  return c.json({
    brief: { task: brief[0]?.title ?? null, spent_today: brief[1] ? Math.round(brief[1].s) : null, reminder: reminders.results[0] ? { text: reminders.results[0].text, due: formatIST(reminders.results[0].due_at) } : null },
    time: formatIST(new Date()), stopped, autopilot, quiet: describeQuiet(quiet),
    google: connected ? ((await writeEnabled(env)) ? 'read+write' : 'read') : 'off',
    ai: { gemini, groq }, quota: Math.round(pressure * 100), yt_units: ytUnits,
    ai_alert: { down: aiNote.down, lines: aiNote.problems.map((p) => p.text) },
    pending, reminders: reminders.results.map((r) => ({ id: r.id, text: r.text, due: formatIST(r.due_at) })),
  });
});

appRoutes.post('/chat', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').trim().slice(0, 2000);
  if (!text) return c.json({ error: 'text khali hai' }, 400);
  // v5.4.3: the position is saved without waiting for a web lookup of the place name (that runs after the reply, see savePhoneFix)
  if (b.lat != null && b.lon != null) await savePhoneFix(c.env, b.lat, b.lon, b.acc, (p) => { try { c.executionCtx.waitUntil(p); } catch { /* no execution context (tests) */ } }).catch(() => null);
  { const k = await killSwitchText(c.env, text); if (k) return c.json({ say: k, spoken: k, pending: [] }); }
  if (await isStopped(c.env)) return c.json({ say: 'STOP mode on hai. Yahan "KIRA START" likho ya Settings mein START dabao.', pending: [] });
  try {
    // X-Kira-Persona (friday|jarvis|edith) from the dashboard AI picker: tone + default specialist only. Unknown values are ignored.
    const persona = parsePersona(c.req.header('x-kira-persona') ?? b.persona);
    const r = await handleText(c.env, 'app', text, { locked: !!b.locked, persona, bg: (p) => { try { c.executionCtx.waitUntil(p); } catch { /* no execution context (tests): the work still runs */ } } });
    return c.json({ say: r.text, spoken: r.spoken, pending: r.pending, meta: r.meta });
  } catch (e) {
    console.error('app chat failed', String(e).slice(0, 200));
    return c.json({ say: 'Boss, andar kuch gadbad ho gayi.', pending: [] }, 500);
  }
});

// Eval suite (scripts/eval.mjs). A dry run of the real brain: reads only (L0 tools), saves no chat history and no facts, runs no shortcut,
// and answers with a trace (specialist, tools the model asked for, provider, steps). Safe to point at the live Worker.
appRoutes.post('/eval', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').trim().slice(0, 2000);
  if (!text) return c.json({ error: 'text khali hai' }, 400);
  try {
    const r = await handleText(c.env, 'eval', text, { eval: true, readOnly: true, locked: !!b.locked, persona: parsePersona(b.persona), noReflect: b.reflect === false, history: evalHistory(b.history) });
    return c.json({ say: r.text, spoken: r.spoken, meta: r.meta });
  } catch (e) {
    console.error('eval failed', String(e).slice(0, 200));
    return c.json({ error: 'eval chalane mein dikkat' }, 500);
  }
});

// Eval judge (npm run eval -- --judge): one fast-model call that grades one open answer against one criterion. Reads nothing private, saves nothing.
appRoutes.post('/eval/judge', async (c) => {
  const b = await json(c);
  const r = await judgeAnswer(c.env, b.question, b.answer, b.criterion);
  return c.json(r);
});

// "Yeh jawab galat tha": 👎 under an answer. The dashboard sends the question, the answer and the turn's meta (tools, provider, specialist).
appRoutes.post('/feedback', async (c) => {
  const b = await json(c);
  try { const id = await addFeedback(c.env, { question: b.question, answer: b.answer, verdict: b.verdict, note: b.note, meta: b.meta }); return c.json({ ok: true, id }); }
  catch (e) { return c.json({ error: (e as Error).message }, 400); }
});
// Past questions and answers are personal, so listing waits for an unlocked phone like /feed.
appRoutes.get('/feedback', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json({ items: await listFeedback(c.env, c.req.query('status'), Number(c.req.query('limit') ?? 50)), counts: await feedbackCounts(c.env) });
});
// Eval cases from the "bad" rows (add ?mark=1 to move them from new to eval once downloaded).
appRoutes.get('/feedback/eval', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json(await evalExport(c.env, c.req.query('mark') === '1'));
});
appRoutes.post('/feedback/:id/status', async (c) => {
  const ok = await setFeedbackStatus(c.env, Number(c.req.param('id')), String((await json(c)).status ?? ''));
  return ok ? c.json({ ok: true }) : c.json({ error: 'nahi mila ya status galat' }, 404);
});
appRoutes.delete('/feedback/:id', async (c) => (await deleteFeedback(c.env, Number(c.req.param('id')))) ? c.json({ ok: true }) : c.json({ error: 'nahi mila' }, 404));

// Same as /chat, but as a server-sent-event stream: `status` events while KIRA thinks / runs a tool / double-checks, then one `final` event with the
// same JSON /chat returns. v4.9: the final answer text also arrives piece by piece as `delta` events (a `reset` event means "forget the pieces so far"); the `final` event always has the whole answer, so a client that ignores deltas still works.
appRoutes.post('/chat/stream', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').trim().slice(0, 2000);
  if (!text) return c.json({ error: 'text khali hai' }, 400);
  const persona = parsePersona(c.req.header('x-kira-persona') ?? b.persona);
  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array>();
  const w = writable.getWriter();
  const emit = (event: string, data: unknown) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => undefined);
  const run = (async () => {
    // v5.4.3: the phone's position is saved while the stream is already open and the checks below run (it used to hold the whole response back,
    // sometimes for seconds when the place-name lookup was slow). The place name itself is looked up after the reply.
    const fixP = b.lat != null && b.lon != null
      ? savePhoneFix(c.env, b.lat, b.lon, b.acc, (p) => { try { c.executionCtx.waitUntil(p); } catch { /* no execution context (tests) */ } }).catch(() => null)
      : null;
    try {
      { const k = await killSwitchText(c.env, text); if (k) { await emit('final', { say: k, spoken: k, pending: [] }); return; } }
      if (await isStopped(c.env)) { await emit('final', { say: 'STOP mode on hai. Yahan "KIRA START" likho ya Settings mein START dabao.', pending: [] }); return; }
      emit('status', { type: 'think', step: 0 });
      if (fixP) await fixP; // the answer may use the new position
      const r = await handleText(c.env, 'app', text, { locked: !!b.locked, persona, bg: (p) => { try { c.executionCtx.waitUntil(p); } catch { /* no execution context (tests): the work still runs */ } }, onEvent: (e) => { void emit(...turnEventToSse(e)); } });
      await emit('final', { say: r.text, spoken: r.spoken, pending: r.pending, meta: r.meta });
    } catch (e) {
      console.error('app chat stream failed', String(e).slice(0, 200));
      await emit('final', { say: 'Boss, andar kuch gadbad ho gayi.', pending: [], error: true });
    } finally { if (fixP) await fixP; await w.close().catch(() => undefined); }
  })();
  try { c.executionCtx.waitUntil(run); } catch { /* no execution context (tests): the stream still completes */ }
  return new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
});

// Documents (v4.5): text of a PDF / note is saved, split into chunks and searched by the doc_search tool. Private, so a locked phone gets nothing.
appRoutes.get('/docs', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json({ items: await listDocs(c.env) });
});
appRoutes.post('/docs', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  try { return c.json({ ok: true, doc: await addDoc(c.env, b.name, b.text) }); }
  catch (e) { return c.json({ error: (e as Error).message }, 400); }
});
appRoutes.delete('/docs/:id', async (c) => (await deleteDoc(c.env, Number(c.req.param('id')))) ? c.json({ ok: true }) : c.json({ error: 'nahi mila' }, 404));

// Phone/browser location (Boss's own device, stored only in D1 settings, never in backups).
appRoutes.post('/location', async (c) => {
  const b = await json(c);
  const l = await saveLocation(c.env, b.lat, b.lon, b.acc);
  return l ? c.json({ ok: true, place: l.place ?? null }) : c.json({ error: 'location galat' }, 400);
});
appRoutes.get('/location', async (c) => c.json({ loc: await getLocation(c.env) }));

appRoutes.get('/approvals', async (c) => isLockedReq(c) ? c.json({ error: LOCKED_MSG }, 403) : c.json({ pending: await listPending(c.env) }));
appRoutes.post('/approvals/:id/:verb', async (c) => {
  const b = await json(c);
  const { id, verb } = c.req.param();
  if (b.locked) return c.json({ say: LOCKED_MSG }, 403); // approving needs an unlocked phone
  if (await isStopped(c.env)) return c.json({ say: 'STOP mode on hai.' }, 409);
  if (verb === 'approve') return c.json({ say: await approvePending(c.env, id) });
  if (verb === 'reject') return c.json({ say: await rejectPending(c.env, id) });
  return c.json({ error: 'verb' }, 400);
});

appRoutes.post('/fcm', async (c) => {
  const t = String((await json(c)).token ?? '');
  if (t.length < 20 || t.length > 4096) return c.json({ error: 'token' }, 400);
  await c.env.DB.prepare('INSERT INTO device_push(token_hash,fcm_token,ts) VALUES(?,?,?) ON CONFLICT(token_hash) DO UPDATE SET fcm_token=excluded.fcm_token, ts=excluded.ts')
    .bind(c.get('dev'), t, Date.now()).run();
  return c.json({ ok: true });
});

// What KIRA sent on its own (briefs, alerts). Needs an unlocked phone because briefs can hold mail and portfolio details.
appRoutes.get('/feed', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const { results } = await c.env.DB.prepare('SELECT id,kind,text,ts FROM feed ORDER BY id DESC LIMIT 30').all();
  return c.json({ items: results });
});

// v5.7 Nateeje (Results): every answer KIRA made on its own (automations, briefs, teammates, YouTube drafts) and every file made in the dashboard.
// The list and the files hold private text, so they wait for an unlocked phone like /feed. The count alone is just a number.
appRoutes.get('/results/count', async (c) => c.json({ unseen: await unseenCount(c.env) }));
appRoutes.get('/results', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json({ items: await listResults(c.env, c.req.query('kind') ?? '') });
});
appRoutes.post('/results/seen', async (c) => { await markSeen(c.env); return c.json({ ok: true }); });
// Boss pins a chat answer (the "Nateeje mein rakho" button under a KIRA reply)
appRoutes.post('/results/answer', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  const text = String(b.text ?? '').trim();
  if (text.length < 2) return c.json({ error: 'Jawab khali hai.' }, 400);
  const id = await saveAnswer(c.env, { source: 'chat', title: String(b.title ?? '').trim() || text.split('\n')[0], text });
  return id ? c.json({ ok: true, id }) : c.json({ error: 'Save nahi ho paya.' }, 500);
});
// A file the dashboard just made (thumbnail, video, picture). Raw body, type in content-type, name/title in the query.
appRoutes.post('/results/file', async (c) => {
  if (c.req.header('x-kira-locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const size = Number(c.req.header('content-length'));
  if (Number.isFinite(size) && size > RESULT_MAX_FILE) return c.json({ error: `File ${RESULT_MAX_FILE / 1e6} MB se badi hai, isliye yahan save nahi hui. Download kar lo.` }, 413);
  try {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const id = await saveFile(c.env, { source: 'dashboard', title: c.req.query('title') ?? '', fname: c.req.query('name') ?? '', mime: c.req.header('content-type') ?? '', bytes });
    return c.json({ ok: true, id });
  } catch (e) {
    if (e instanceof ResultRefusal) return c.json({ error: e.message }, 400);
    console.error('result file failed', String(e).slice(0, 160));
    return c.json({ error: 'File save nahi ho payi.' }, 500);
  }
});
// A stored file comes back only as a download (attachment + nosniff), never rendered as a page.
appRoutes.get('/results/:id/file', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const f = await loadFile(c.env, Number(c.req.param('id')));
  if (!f) return c.json({ error: 'File nahi mili.' }, 404);
  return new Response(f.bytes.buffer as ArrayBuffer, { headers: { 'content-type': f.mime, 'content-disposition': `attachment; filename="${f.fname}"`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
});
appRoutes.delete('/results/:id', async (c) => (await deleteResult(c.env, Number(c.req.param('id')))) ? c.json({ ok: true }) : c.json({ error: 'nahi mila' }, 404));

// Phase 13: read-only picture of tasks, habits, spending, birthdays, goals. Personal data, so never while locked.
// Dashboard quick-add. Same rules as the chat tools: only plain adds, never deletes. Locked phone: only quick capture (task, habit, expense).
const lifeWrite = async (c: any, needsUnlocked: boolean, fn: (b: any) => Promise<string>) => {
  const b = await json(c);
  if (needsUnlocked && b.locked) return c.json({ error: LOCKED_MSG }, 403);
  try { return c.json({ say: await fn(b) }); }
  catch (e) { if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400); throw e; }
};
appRoutes.post('/life/task', (c) => lifeWrite(c, false, (b) => addTask(c.env, { title: b.title, due: b.due || undefined, prio: b.prio || undefined, tag: b.tag || undefined })));
appRoutes.post('/life/task/:id/done', (c) => lifeWrite(c, true, () => completeTask(c.env, Number(c.req.param('id')))));
// Owner taps + confirm() in the dashboard. Only these kinds, only while unlocked. (Through chat/voice every delete still needs approval.)
appRoutes.post('/life/task/:id/delete', (c) => lifeWrite(c, true, () => deleteTask(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/note/:id/delete', (c) => lifeWrite(c, true, () => deleteNote(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/before/:id/delete', (c) => lifeWrite(c, true, () => deleteDated(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/expense/:id/delete', (c) => lifeWrite(c, true, () => deleteExpense(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/journal/:id/delete', (c) => lifeWrite(c, true, () => deleteJournal(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/ledger/:id/delete', (c) => lifeWrite(c, true, () => deleteLedger(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/person/:id/delete', (c) => lifeWrite(c, true, () => deletePersonId(c.env, Number(c.req.param('id')))));
appRoutes.post('/life/note/:id/pin', (c) => lifeWrite(c, true, (b) => pinNote(c.env, Number(c.req.param('id')), b.on !== false)));
appRoutes.post('/life/note/:id/edit', (c) => lifeWrite(c, true, (b) => editNote(c.env, Number(c.req.param('id')), { text: b.text, kind: b.kind || undefined, tags: b.tags || undefined })));
appRoutes.post('/life/habit', (c) => lifeWrite(c, false, (b) => logHabit(c.env, b.name)));
appRoutes.post('/life/expense', (c) => lifeWrite(c, false, (b) => addExpense(c.env, { amount: parseAmount(String(b.amount ?? '')) ?? b.amount, category: b.category || undefined, note: b.note || undefined, day: b.day || undefined })));
// A bill with several lines: each line is saved as its own expense (the bill photo draft's "Alag-alag save").
appRoutes.post('/life/expense/split', (c) => lifeWrite(c, false, (b) => addExpenseSplit(c.env, { items: Array.isArray(b.items) ? b.items.map((x: any) => ({ ...x, amount: parseAmount(String(x?.amount ?? '')) ?? x?.amount })) : b.items, day: b.day || undefined, shop: b.shop || undefined })));
// Phase 15. Quick capture (say, note) also works on a locked phone; everything else needs an unlocked one.
appRoutes.post('/life/say', (c) => lifeWrite(c, false, (b) => quickEntry(c.env, String(b.text ?? '').slice(0, 300), { locked: !!b.locked })));
appRoutes.post('/life/note', (c) => lifeWrite(c, false, (b) => addNote(c.env, { text: b.text, kind: b.kind || undefined, tags: b.tags || undefined })));
appRoutes.get('/life/notes', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  try { return c.json({ items: (await findNotes(c.env, { query: c.req.query('q'), tag: c.req.query('tag'), kind: c.req.query('kind'), limit: 20 })).map((n) => ({ id: n.id, kind: n.kind, text: n.text, tags: n.tags.trim(), pinned: !!n.pinned })) }); }
  catch (e) { if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400); throw e; }
});
// Phase 16: Fitness. The /fitness/ page is the only writer of the plan state; KIRA's own logs wait here as ops until the page applies and acknowledges them.
// Personal health data, so never while locked. Text is data: the page renders it with its own escaping, the dashboard card with textContent.
appRoutes.get('/fitness/state', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const f = await loadFit(c.env);
  return c.json({ exists: !!f, d: f?.raw ?? '', u: f?.u ?? 0, ops: await pendingOps(c.env) });
});
appRoutes.put('/fitness/state', async (c) => {
  const text = await c.req.text();
  if (text.length > 450_000) return c.json({ error: 'bahut bada' }, 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return c.json({ error: 'JSON galat' }, 400); }
  const r = await saveFit(c.env, body);
  return r.ok ? c.json({ ok: true, u: r.u }) : c.json({ error: r.error, u: r.u }, r.status);
});
appRoutes.post('/fitness/ops/ack', async (c) => c.json({ acked: await ackOps(c.env, (await json(c)).ids) }));
appRoutes.get('/fitness/summary', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const day = istParts().day;
  return c.json({ text: todayText(await dayView(c.env, day), day) });
});
// Dashboard fitness panel: everything the Telegram commands do, without Telegram. Same actions, same validation (a ToolRefusal is a plain 400 message).
const fitDo = async (c: any, fn: () => Promise<string>) => {
  try { return c.json({ text: await fn() }); } catch (e) { if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400); throw e; }
};
appRoutes.get('/fitness/today', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const day = istParts().day, v = await dayView(c.env, day), n = await nudgeSetting(c.env);
  return c.json({ day, linked: !!v, view: v, nudge: n === null ? 'off' : fmtSlot(n) });
});
appRoutes.post('/fitness/log', async (c) => {
  const b = await json(c);
  switch (b.kind) {
    case 'water': return fitDo(c, () => logWater(c.env, b.glasses ?? 1));
    case 'weight': return fitDo(c, () => logWeight(c.env, b.kg, b.waist));
    case 'food': return fitDo(c, () => logFood(c.env, b.name, b.kcal, b.protein));
    case 'task': return fitDo(c, () => markTask(c.env, b.task));
    case 'custom': return fitDo(c, () => addCustom(c.env, b.text));
    default: return c.json({ error: 'kind galat hai' }, 400);
  }
});
appRoutes.get('/fitness/report', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  const day = istParts().day, k = c.req.query('kind');
  if (k !== 'week' && k !== 'progress') return c.json({ error: 'kind galat hai' }, 400);
  return c.json({ text: k === 'week' ? await weekText(c.env, day) : await progressText(c.env, day) });
});
appRoutes.post('/fitness/nudge', async (c) => { const b = await json(c); return fitDo(c, () => setNudge(c.env, String(b.value ?? ''))); });
// The dashboard form (date + time + repeat) -> the same "offsets + when-words" text the Telegram command uses.
const datedSpec = (b: any): string => {
  const date = String(b.date ?? ''), time = String(b.time ?? ''), rep = String(b.repeat ?? 'once');
  if (!validDay(date)) throw new ToolRefusal('Tareekh chuno.');
  const when = rep === 'monthly' ? `monthly ${Number(date.slice(8, 10))} ${time}` : rep === 'yearly' ? `yearly ${date.slice(8, 10)}/${date.slice(5, 7)} ${time}` : `${date} ${time}`;
  return `${String(b.offsets ?? '')} ${when}`;
};
appRoutes.post('/life/before', (c) => lifeWrite(c, true, (b) => addDated(c.env, b.text, datedSpec(b))));
appRoutes.post('/life/before/:id/edit', (c) => lifeWrite(c, true, (b) => editDated(c.env, Number(c.req.param('id')), { text: b.text || undefined, spec: b.date ? datedSpec(b) : undefined })));
appRoutes.post('/life/pomo', (c) => lifeWrite(c, true, (b) => pomoStart(c.env, { minutes: b.minutes || undefined, rounds: b.rounds || undefined, label: b.label || undefined })));
appRoutes.post('/life/pomo/stop', (c) => lifeWrite(c, true, () => pomoStop(c.env)));
// Bill photo -> a DRAFT only (nothing is saved until Boss taps Save, which calls /life/expense). The dashboard crops the photo before sending;
// `ack` makes anyone calling this route say that no card/bank number is visible in what is sent.
appRoutes.post('/life/bill', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (b.ack !== true) return c.json({ error: 'Pehle confirm karo ki photo mein card/bank number nahi dikh raha (crop kar do).' }, 400);
  if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
  try {
    const draft = await readBill(c.env, { mime: String(b.mime ?? ''), b64: String(b.data ?? '') });
    // hold:true (the phone app, for Live voice): keep the draft 15 minutes so Boss can say "save karo". Still nothing is saved here.
    if (b.hold === true) { await holdBill(c.env, draft); return c.json({ draft, say: `${billSummary(draft)} Live voice mein bolo: "bill save karo".` }); }
    return c.json({ draft });
  }
  catch (e) { return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? 'Ye bill nahi padh payi.') }, e instanceof ToolRefusal ? 400 : 422); }
});
appRoutes.get('/life/expenses.csv', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  try {
    const x = await expensesCsv(c.env, c.req.query('range') || 'month');
    return c.body(x.csv, 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${x.name}"`, 'cache-control': 'no-store' });
  } catch (e) { if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400); throw e; }
});
appRoutes.get('/life', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json(await lifeSnapshot(c.env));
});

// "Aaj" card on the Home tab: today's calendar, reminders, tasks, habits, birthdays, spending. Personal, so a locked phone gets nothing.
appRoutes.get('/today', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json(await todayBrief(c.env));
});

appRoutes.get('/mail', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  try {
    const { items, hidden } = await unreadMails(c.env, 8);
    return c.json({ items: items.map((m) => ({ id: m.id, from: m.from, subject: m.subject })), hidden });
  } catch (e) { return c.json({ error: friendlyError(e) ?? 'mail nahi mila' }, 502); }
});

// REAL portfolio: the same fixed template as Telegram /portfolio, no AI in between. Never while locked.
appRoutes.get('/portfolio', async (c) => {
  if (c.req.query('locked') === '1') return c.json({ error: LOCKED_MSG }, 403);
  return c.json({ text: (await stockCommand(c.env, '/portfolio')) ?? 'Portfolio nahi mila.' });
});

// Natural female voice. 204 = use the device's own voice instead (no key, daily cap reached, or error).
appRoutes.post('/tts', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').slice(0, 1500);
  // v5.9: the app may name the voice (engine + name + language); only catalog names are accepted
  const pick = parsePick(b.engine, b.voice, b.lang, text);
  const r = await synthesize(c.env, text, c.req.header('x-kira-persona') ?? b.persona, pick);
  // v5.13.2: an Edge pick that fails says why (the app shows it); every other engine keeps the plain 204
  if (!r && pick?.engine === 'edge') return c.json({ error: edgeLastError || 'Edge awaaz nahi bani' }, 502);
  return r ? c.json(r) : c.body(null, 204);
});

// v5.9: which server voice engines are ready (the voice picker in the app greys out the rest)
appRoutes.get('/voices', async (c) => c.json(await voiceStatus(c.env)));

// ---- v5.0 Settings inside the app: everything Boss used to need Telegram for.
appRoutes.get('/settings', async (c) => {
  const env = c.env;
  return c.json({
    autopilot: await autopilotOn(env), autopilot_help: AUTOPILOT_HELP,
    voice_open: await flagOn(env, 'voice_open'), portfolio_ai: await flagOn(env, 'portfolio_ai'),
    stopped: await isStopped(env), wa_allowed: await waList(env),
    google: (await isConnected(env)) ? ((await writeEnabled(env)) ? 'read+write' : 'read') : 'off',
  });
});
// Only Boss's own paired device can change these (a device token is needed for every /app route). The AI has no tool for them.
appRoutes.post('/settings', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (typeof b.autopilot === 'boolean') await setAutopilot(c.env, b.autopilot);
  for (const f of ['voice_open', 'portfolio_ai'] as const) if (typeof b[f] === 'boolean') { await setSetting(c.env, f, b[f] ? '1' : '0'); await audit(c.env, 'flag', 'L3', b[f] ? 'on' : 'off', f); }
  return c.json({ ok: true, autopilot: await autopilotOn(c.env), voice_open: await flagOn(c.env, 'voice_open'), portfolio_ai: await flagOn(c.env, 'portfolio_ai') });
});
// Google login from the app: returns the one-time link, the app opens it in the browser. write=true (default) also asks for send/calendar/YouTube permission.
appRoutes.post('/google/connect', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  try { return c.json({ url: await startConnect(c.env, b.write !== false) }); }
  catch (e) { return c.json({ error: `Google setup adhura hai: ${String(e instanceof Error ? e.message : e).slice(0, 150)}` }, 400); }
});
appRoutes.post('/google/disconnect', async (c) => {
  if ((await json(c)).locked) return c.json({ error: LOCKED_MSG }, 403);
  await googleDisconnect(c.env);
  return c.json({ ok: true });
});
appRoutes.get('/wa/list', async (c) => c.json({ allowed: await waList(c.env) }));
appRoutes.post('/wa/allow', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  const name = String(b.name ?? '').slice(0, 40);
  if (!name.trim()) return c.json({ error: 'naam chahiye' }, 400);
  return c.json({ allowed: await waAllow(c.env, name, b.on !== false) });
});

appRoutes.post('/stop', async (c) => {
  const on = !!(await json(c)).on;
  await setSetting(c.env, 'stop', on ? '1' : '0'); await audit(c.env, 'kill_switch', 'L0', on ? 'stop-app' : 'start-app');
  return c.json({ stopped: on });
});

// ---- WhatsApp bridge (the phone reads notifications; replies go through approval + the notification's own reply action)
appRoutes.post('/wa/incoming', async (c) => {
  const b = await json(c);
  return c.json(await incomingWhatsApp(c.env, String(b.contact ?? '').slice(0, 60), String(b.text ?? '')));
});
appRoutes.post('/wa/draft', async (c) => {
  const b = await json(c);
  const r = await executeTool(c.env, 'wa_reply', { contact: b.contact, text: b.text, key: b.key }, 'owner', { locked: !!b.locked });
  return c.json({ say: r.text, pending: r.pending ? [r.pending] : [] });
});

// ---- YouTube upload from the phone: the app sends title/caption/tags + file size; Boss approves the exact text, then the phone uploads the file itself
appRoutes.post('/yt/draft', async (c) => {
  const b = await json(c);
  const r = await executeTool(c.env, 'youtube_upload', {
    title: b.title, description: b.description, tags: b.tags, kind: b.kind, privacy: b.privacy, size: b.size, mime: b.mime, ref: b.ref,
  }, 'owner', { locked: !!b.locked });
  return c.json({ say: r.text, pending: r.pending ? [r.pending] : [] });
});

// ---- v5.2 YouTube tab (overview, analyze, SEO, thumbnail, comments, approval buttons): see ytroutes.ts
mountYoutube(appRoutes);
mountInstagram(appRoutes); // v5.17 Instagram tab: see igroutes.ts
mountJobs(appRoutes);
mountShorts(appRoutes);
mountGrowth(appRoutes); // reach analysis
mountVoice(appRoutes); // voice settings of the Instagram and Shorts tabs

// ---- Offline sync: entries the phone wrote with no internet (max 50 per call; see offline.ts)
appRoutes.post('/offline/sync', async (c) => {
  const b = await json(c);
  if (!Array.isArray(b.items)) return c.json({ error: 'items chahiye' }, 400);
  if (await isStopped(c.env)) return c.json({ results: [], stopped: true }, 409);
  return c.json({ results: await syncOffline(c.env, b.items) });
});

// ---- Phone command queue
appRoutes.get('/outbox', async (c) => c.json({ items: await claimOutbox(c.env) }));
appRoutes.post('/outbox/:id', async (c) => {
  const b = await json(c);
  await finishOutbox(c.env, Number(c.req.param('id')), !!b.ok, String(b.note ?? ''));
  return c.json({ ok: true });
});

// ---- Meeting mode
appRoutes.post('/meeting', async (c) => {
  const b = await json(c);
  const transcript = String(b.transcript ?? '');
  if (transcript.trim().length < 40) return c.json({ error: 'transcript bahut chhota hai' }, 400);
  return c.json(await saveMeeting(c.env, String(b.title ?? ''), transcript));
});
appRoutes.get('/meetings', async (c) => {
  if (isLockedReq(c)) return c.json({ error: LOCKED_MSG }, 403);
  const { results } = await c.env.DB.prepare('SELECT id,ts,title,summary,actions FROM meetings ORDER BY id DESC LIMIT 30').all<any>();
  return c.json({ items: results.map((m) => ({ ...m, actions: (() => { try { const a = JSON.parse(m.actions || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } })() })) });
});

// ---- Dashboard data
appRoutes.get('/facts', async (c) => isLockedReq(c) ? c.json({ error: LOCKED_MSG }, 403) : c.json({ items: await listFacts(c.env, 300) }));
appRoutes.post('/facts', async (c) => {
  const b = await json(c);
  if (b.locked || isLockedReq(c)) return c.json({ error: LOCKED_MSG }, 403);
  return c.json(await addFact(c.env, String(b.text ?? ''), 'note', 'user'));
});
appRoutes.delete('/facts/:id', async (c) => isLockedReq(c) ? c.json({ error: LOCKED_MSG }, 403) : c.json({ ok: await deleteFact(c.env, Number(c.req.param('id'))) }));
appRoutes.get('/audit', async (c) => {
  if (isLockedReq(c)) return c.json({ error: LOCKED_MSG }, 403);
  const { results } = await c.env.DB.prepare('SELECT ts,tool,level,status,detail FROM audit ORDER BY id DESC LIMIT 60').all();
  return c.json({ items: results });
});
appRoutes.get('/devices', async (c) => c.json({ items: await listDevices(c.env), me: c.get('dev').slice(0, 6) }));
appRoutes.delete('/devices/:id', async (c) => isLockedReq(c) ? c.json({ error: LOCKED_MSG }, 403) : c.json({ ok: await revokeDevice(c.env, c.req.param('id')) }));
appRoutes.get('/export', async (c) => isLockedReq(c) ? c.json({ error: LOCKED_MSG }, 403) : c.body(JSON.stringify(await buildBackup(c.env)), 200, {
  'content-type': 'application/json', 'content-disposition': 'attachment; filename="kira-backup.json"',
}));
appRoutes.post('/restore', async (c) => {
  if (isLockedReq(c)) return c.json({ error: LOCKED_MSG }, 403);
  const text = await c.req.text();
  if (text.length > 4_000_000) return c.json({ error: 'file bahut badi' }, 413);
  try { return c.json({ say: await restoreBackup(c.env, JSON.parse(text)) }); }
  catch (e) { return c.json({ error: String(e instanceof Error ? e.message : e).slice(0, 150) }, 400); }
});



// ---- Phase 10: Live voice and EDITH (photos, PDFs, shared links). All need an unlocked phone except the Live tool bridge,
// which applies the lock policy per call.
appRoutes.post('/live/token', async (c) => {
  try { return c.json(await mintLiveToken(c.env, c.req.header('x-kira-persona') ?? (await json(c)).persona)); }
  catch (e) { return c.json({ error: friendlyError(e) ?? 'Live voice abhi nahi chal sakti.' }, 503); }
});
appRoutes.post('/live/tool', async (c) => {
  const b = await json(c);
  return c.json(await liveTool(c.env, String(b.name ?? ''), b.args, !!b.locked));
});
appRoutes.post('/vision', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
  try { return c.json({ answer: await askAboutMedia(c.env, { mime: String(b.mime ?? ''), b64: String(b.data ?? ''), question: String(b.question ?? '') }) }); }
  catch (e) { return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? 'Ye file nahi padh payi.') }, 422); }
});
appRoutes.post('/share', async (c) => {
  const b = await json(c);
  if (b.locked) return c.json({ error: LOCKED_MSG }, 403);
  if (await isStopped(c.env)) return c.json({ error: 'STOP mode on hai.' }, 409);
  try { return c.json({ summary: await summarizeShared(c.env, { url: b.url ? String(b.url) : undefined, text: b.text ? String(b.text) : undefined }) }); }
  catch (e) { return c.json({ error: e instanceof AIUnavailable ? AI_DOWN : (friendlyError(e) ?? 'Ye share nahi padh payi.') }, 422); }
});


// Dashboard is the control room: any "/command" runs here (same handlers as Telegram, no AI call).
appRoutes.post('/cmd', async (c) => {
  const b = await json(c);
  const text = String(b.text ?? '').trim().slice(0, 1000);
  if (!text.startsWith('/')) return c.json({ error: 'command / se shuru hona chahiye' }, 400);
  if (b.locked && !['/help', '/stockky', '/health', '/ai'].includes(text.split(/\s+/)[0].toLowerCase())) return c.json({ error: LOCKED_MSG }, 403);
  const low = text.split(/\s+/)[0].toLowerCase();
  if (low === '/stop' || low === '/kira') return c.json({ text: 'STOP/START ke liye Status tab ka button use karo.' });
  try {
    const r = await dashCommand(c.env, text);
    return c.json(r ?? { text: DASH_HELP });
  } catch (e) {
    if (e instanceof ToolRefusal) return c.json({ error: e.message }, 400);
    console.error('dash cmd failed', String(e).slice(0, 200));
    return c.json({ error: 'Command chalate waqt dikkat aayi.' }, 500);
  }
});
appRoutes.post('/pair/new', async (c) => c.json({ code: await createPairCode(c.env), server: c.env.PUBLIC_URL }));

// "AI" tab: every AI KIRA has, failover order, on/off, today's use, health, and a test button.
appRoutes.get('/ai', async (c) => c.json({ items: await aiStatus(c.env) }));
appRoutes.post('/ai', async (c) => {
  const b = await json(c);
  if (Array.isArray(b.order)) await setOrder(c.env, b.order.map(String));
  if (typeof b.name === 'string' && typeof b.on === 'boolean') await setEnabled(c.env, b.name, b.on);
  await audit(c.env, 'ai_config', 'L3', 'ok', JSON.stringify({ order: b.order, name: b.name, on: b.on }).slice(0, 200));
  return c.json({ items: await aiStatus(c.env) });
});
appRoutes.post('/ai/test', async (c) => c.json(await testProvider(c.env, String((await json(c)).name ?? ''))));

appRoutes.get('/health', async (c) => c.json(await healthReport(c.env)));
