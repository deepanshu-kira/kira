// v5.7: Nateeje (results store), clear AI-limit message, shorter prompts, direct tool answers, YouTube extras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { deleteResult, listResults, loadFile, markSeen, saveAnswer, saveFile, unseenCount, ResultRefusal, KEEP_FILES, KEEP_ANSWERS, MAX_FILE_BYTES } from '../src/app/results.ts';
import { aiProblems, aiDownMessage } from '../src/ai/provider.ts';
import { addUsage, setSetting } from '../src/db.ts';
import { proactive } from '../src/friday/notify.ts';
import { directAnswer, DIRECT_TOOLS, buildSystem, agentRules, handleText } from '../src/brain/agent.ts';
import { classifyComment, sortComments, replyCandidates, formatTriage, bestPostingTimes, formatBestTime, recordThumb, listThumbs, setThumbCtr, formatThumbs, KEEP_THUMBS } from '../src/google/ytinsight.ts';

const mk = () => { const { D1 } = makeDb(); return makeEnv(D1, { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' } as any); };

test('results: an answer is saved, listed, counted as unseen and cleaned of secrets', async () => {
  const env = mk();
  const id = await saveAnswer(env, { source: 'automation', title: '', text: 'Pehli line\nmail a@b.com key sk-ABCDEFGHIJKLMNOPQRSTUVWX' });
  assert.ok(id);
  const [r] = await listResults(env);
  assert.equal(r.kind, 'answer'); assert.equal(r.title, 'Pehli line'); assert.equal(await unseenCount(env), 1);
  await markSeen(env); assert.equal(await unseenCount(env), 0);
  assert.equal(await saveAnswer(env, { source: 'x', title: 't', text: '   ' }), null);
});

test('results: only the newest KEEP_ANSWERS answers stay', async () => {
  const env = mk();
  for (let i = 0; i < KEEP_ANSWERS + 5; i++) await saveAnswer(env, { source: 'chat', title: `t${i}`, text: `jawab ${i}` });
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM results WHERE kind='answer'").first<{ n: number }>())!.n, KEEP_ANSWERS);
});

test('results: a file round-trips byte for byte, across chunks, and can be deleted with its chunks', async () => {
  const env = mk();
  const bytes = new Uint8Array(1_300_000).map((_, i) => (i * 31) % 251);
  const id = await saveFile(env, { source: 'dashboard', title: 'Meri video', mime: 'video/webm; codecs=vp9', bytes });
  const f = await loadFile(env, id);
  assert.ok(f); assert.equal(f!.mime, 'video/webm'); assert.equal(f!.fname, 'Meri-video.webm'); assert.deepEqual(f!.bytes, bytes);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM result_chunks WHERE result_id=?').bind(id).first<{ n: number }>())!.n, 3);
  assert.equal(await deleteResult(env, id), true);
  assert.equal(await loadFile(env, id), null);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM result_chunks').first<{ n: number }>())!.n, 0);
});

test('results: html/svg files and oversize files are refused, and only KEEP_FILES files are kept', async () => {
  const env = mk();
  await assert.rejects(saveFile(env, { source: 'd', title: 'x', mime: 'text/html', bytes: new Uint8Array([1]) }), ResultRefusal);
  await assert.rejects(saveFile(env, { source: 'd', title: 'x', mime: 'image/svg+xml', bytes: new Uint8Array([1]) }), ResultRefusal);
  await assert.rejects(saveFile(env, { source: 'd', title: 'x', mime: 'image/png', bytes: new Uint8Array(MAX_FILE_BYTES + 1) }), /MB se badi/);
  await assert.rejects(saveFile(env, { source: 'd', title: 'x', mime: 'image/png', bytes: new Uint8Array(0) }), ResultRefusal);
  for (let i = 0; i < KEEP_FILES + 3; i++) await saveFile(env, { source: 'd', title: `f${i}`, mime: 'image/png', bytes: new Uint8Array([1, 2, i]) });
  assert.equal((await listResults(env, 'file')).length, KEEP_FILES);
  assert.equal((await env.DB.prepare('SELECT COUNT(DISTINCT result_id) AS n FROM result_chunks').first<{ n: number }>())!.n, KEEP_FILES);
});

test('results: a brief held in quiet hours is still saved in full', async () => {
  const env = mk();
  await setSetting(env, 'quiet_start', '00:00'); await setSetting(env, 'quiet_end', '23:59');
  assert.equal(await proactive(env, 'brief:morning', 'Subah ki brief\n' + 'x'.repeat(3000), 'normal'), 'held');
  const [r] = await listResults(env, 'answer');
  assert.equal(r.source, 'brief'); assert.ok(r.text.length > 2500);
});

test('ai limit message: names each AI that is stopped and until when', async () => {
  const env = mk();
  assert.deepEqual((await aiProblems(env)).problems, []);
  await addUsage(env, 'gemini', 800);
  await setSetting(env, 'ai_off', 'groq');
  const r = await aiProblems(env);
  assert.equal(r.down, true);
  assert.ok(r.problems.some((p) => p.name === 'gemini' && p.kind === 'capped' && /800\/800/.test(p.text)));
  assert.ok(r.problems.some((p) => p.name === 'groq' && p.kind === 'off'));
  const msg = await aiDownMessage(env);
  assert.match(msg, /Google Gemini/); assert.match(msg, /Groq/); assert.match(msg, /kharcha 200 chai/);
});

test('direct answers: time and reminders are read out as they are, in the asker\'s script', () => {
  assert.ok(DIRECT_TOOLS.has('get_time') && DIRECT_TOOLS.has('list_reminders') && !DIRECT_TOOLS.has('mail_unread'));
  assert.equal(directAnswer('get_time', '5 Dec, 4:10 PM', 'kitne baje hain'), 'Boss, abhi 5 Dec, 4:10 PM.');
  assert.match(directAnswer('get_time', '5 Dec', 'समय क्या है'), /^बॉस, अभी/);
  assert.equal(directAnswer('list_reminders', 'Koi reminder pending nahi.', 'mere reminders'), 'Boss, Koi reminder pending nahi.');
  assert.match(directAnswer('list_reminders', '#1 kal - doodh', 'mere reminders'), /aapke reminders:\n#1/);
});

test('prompt: each specialist gets only the rules for tools it really has', () => {
  assert.doesNotMatch(agentRules('scout'), /approval card|mail_find_contact|phone_open_app|add_rule/);
  assert.doesNotMatch(agentRules('stock'), /mail_find_contact|phone_open_app|youtube_upload/);
  assert.match(agentRules('stock'), /add_rule/); assert.match(agentRules('general'), /team_ask/);
  assert.match(agentRules('phone'), /phone_open_app/); assert.match(agentRules('tube'), /youtube_upload/);
  assert.doesNotMatch(agentRules('mail'), /youtube_upload|phone_open_app/);
  const g = buildSystem([], false, 'general', null, true, '', '', null, false), s = buildSystem([], false, 'scout', null, true, '', '', null, false);
  assert.ok(g.length < 25_000, `general prompt ${g.length}`); assert.ok(s.length < 9_500, `scout prompt ${s.length}`); // v5.10: 9_000 -> 9_500 (web_ask line + rule are now in every specialist)
  assert.match(g, /skill_capabilities/); assert.match(g, /OUTPUT: reply ONLY with a JSON object/);
});

const gem = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
test('agent: "kitne baje hain" is answered after the tool with ONE AI call; a non-lookup tool still gets its second call', async () => {
  const run = async (tool: string, ask: string, args: Record<string, unknown> = {}) => {
    const { D1 } = makeDb(); const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
    await setSetting(env, 'quiet_start', 'off');
    let n = 0;
    const f = stubFetch({ generativelanguage: (u: string) => { const v = n++ === 0 ? gem({ say: '', tool: { name: tool, args }, remember: [] }) : gem({ say: 'dusra jawab', tool: null, remember: [] }); return u.includes('streamGenerateContent') ? new Response(`data: ${JSON.stringify(v)}\n\n`) : v; } });
    try { const r = await handleText(env, 'app', ask, {}); return { n, text: r.text }; } finally { f.restore(); }
  };
  const a = await run('get_time', 'abhi ghadi mein kya ho raha hai zara dekho');
  assert.equal(a.n, 1); assert.match(a.text, /^Boss, abhi /);
  const b = await run('search_memory', 'meri purani yaad se batao ki shaam ko kya karta hoon', { query: 'shaam' });
  assert.equal(b.n, 2); assert.equal(b.text, 'dusra jawab');
});

const cm = (text: string, likes = 0, id = text.slice(0, 5)) => ({ id, threadId: id, author: 'A', text, likes, replies: 0, at: '2026-12-01' });
test('comments: spam, questions and praise are told apart; a link with a question mark is still spam', () => {
  assert.equal(classifyComment('Subscribe to my channel https://x.com'), 'spam');
  assert.equal(classifyComment('Is link pe kya hai? www.abc.in'), 'spam');
  assert.equal(classifyComment('WHATSAPP NOW 9876543210 EARN MONEY'), 'spam');
  assert.equal(classifyComment('Bhai ye kaise banaya'), 'question');
  assert.equal(classifyComment('यह कैसे करें'), 'question');
  assert.equal(classifyComment('Does this work on phone?'), 'question');
  assert.equal(classifyComment('Bahut badhiya video bhai'), 'praise');
  assert.equal(classifyComment('धन्यवाद'), 'praise');
  assert.equal(classifyComment('hmm ok'), 'other'); assert.equal(classifyComment(''), 'other');
});

test('comments: questions come first, most liked first, and spam never becomes a reply candidate', () => {
  const rows = [cm('nice video', 1, 'a'), cm('kaise karte hain?', 2, 'b'), cm('kya price hai?', 9, 'c'), cm('join my channel https://x.com', 50, 'd'), cm('ok', 0, 'e')];
  const s = sortComments(rows);
  assert.deepEqual(s.question.map((r) => r.id), ['c', 'b']); assert.deepEqual(s.spam.map((r) => r.id), ['d']);
  assert.deepEqual(replyCandidates(rows, 3).map((r) => r.id), ['c', 'b', 'a']);
  const t = formatTriage(rows);
  assert.match(t, /2 sawal, 1 tareef, 1 spam/); assert.ok(t.indexOf('SAWAL') < t.indexOf('SPAM'));
  assert.equal(formatTriage([]), 'Is video par comment nahi mile.');
});

const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const vid = (i: number, utc: string, views: number, o: Partial<{ privacy: string; short: boolean }> = {}) => ({ id: 'v' + i, title: 't', description: '', tags: [], categoryId: '', language: '', published: utc.slice(0, 10), publishedAt: utc, durationSec: 60, privacy: o.privacy ?? 'public', publishAt: '', views, likes: 0, comments: 0, short: o.short ?? true });
test('best time: slots ranked by views per day from public Shorts (IST); thin data says so', () => {
  assert.match(formatBestTime(bestPostingTimes([vid(1, '2026-11-01T12:30:00Z', 1000)] as any, 'short', NOW)), /kam se kam 8 chahiye/);
  const vids = [
    ...[1, 2, 3, 4].map((i) => vid(i, `2026-11-0${i}T12:30:00Z`, 3000 + i * 10)),
    ...[5, 6, 7, 8].map((i) => vid(i, `2026-11-${10 + i}T04:30:00Z`, 100 + i)),
    vid(9, '2026-11-20T12:30:00Z', 99999, { privacy: 'private' }), vid(10, '2026-12-04T12:30:00Z', 99999), vid(11, '2026-11-02T12:30:00Z', 99999, { short: false }),
  ];
  const b = bestPostingTimes(vids as any, 'short', NOW);
  assert.equal(b.used, 8); assert.equal(b.bestSlot!.slot, 2);
  assert.match(formatBestTime(b), /shaam \(16-21\)/); assert.equal(bestPostingTimes(vids as any, 'video', NOW).used, 1);
});

test('thumbnail memory: remembered, CTR validated, best look reported, only the newest KEEP_THUMBS kept', async () => {
  const env = mk();
  assert.match(formatThumbs(await listThumbs(env)), /Abhi koi thumbnail yaad nahi/);
  await recordThumb(env, 'abc123', 'Dhamaka offer'); await recordThumb(env, 'def456', 'Naya trick');
  const rows = await listThumbs(env);
  assert.equal(rows.length, 2);
  assert.match(await setThumbCtr(env, 99, 5), /nahi mila/);
  assert.match(await setThumbCtr(env, rows[0].id, 150), /0 se 100/); assert.match(await setThumbCtr(env, rows[0].id, 0), /0 se 100/);
  assert.match(await setThumbCtr(env, rows[1].id, 4.5, 1200), /4.5%/);
  assert.match(formatThumbs(await listThumbs(env)), /kam se kam 2 thumbnail/);
  await setThumbCtr(env, rows[0].id, 7.25);
  const t = formatThumbs(await listThumbs(env));
  assert.match(t, new RegExp(`sabse accha: #${rows[0].id}`, 'i')); assert.match(t, /7.25%/);
  for (let i = 0; i < 50; i++) await recordThumb(env, 'v' + i, 'x' + i);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM yt_thumbs').first<{ n: number }>())!.n, KEEP_THUMBS);
});
