import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIdeas, parseBrief, chunkText, pickIdea, formatBrief, formatBank, type Idea } from '../src/ai/ytlab.ts';
import { pickDueJob } from '../src/friday/schedule.ts';
import { quickIntent } from '../src/brain/intents.ts';

const idea = (o: Partial<Idea>): Idea => ({ id: 'a1', kind: 'short', title: 'T', hook: 'h', angle: 'a', keyword: 'k', why: 'w', status: 'new', ...o });

test('parseIdeas: re-types fields, drops duplicates and used titles, strips html', () => {
  const raw = '```json\n' + JSON.stringify({ ideas: [
    { kind: 'Short', title: 'Ek <b>naya</b> idea', hook: 'Suno', angle: 'alag', keyword: 'k1', why: 'abhi' },
    { kind: 'long', title: 'Ek naya idea', hook: 'dup' },
    { kind: 'long', title: 'Purana title', hook: 'used' },
    { kind: 'long', title: 'Teesra', hook: 'x' }, { title: '' }, 'junk',
  ] }) + '\n```';
  const r = parseIdeas(raw, ['purana title']);
  assert.deepEqual(r.map((x) => [x.kind, x.title]), [['short', 'Ek naya idea'], ['long', 'Teesra']]);
  assert.ok(r.every((x) => /^[a-z0-9]{3,}$/.test(x.id) && x.status === 'new'));
  assert.deepEqual(parseIdeas('not json'), []);
});

test('parseBrief: needs scenes, clips fields, keeps scene order', () => {
  assert.equal(parseBrief('{"title":"x"}'), null);
  const b = parseBrief(JSON.stringify({ title: 'Title', hook: 'H', style: 'S', scenes: [{ time: '0:00', voice: 'v1', visual: 'p1', text: 't1' }, { time: '0:07', voice: 'v2', visual: 'p2' }, {}], tags: ['a', 'b'], hashtags: ['Shorts', '#x'], description: 'D', tips: ['t'] }));
  assert.ok(b);
  assert.equal(b!.scenes.length, 2);
  assert.deepEqual(b!.hashtags, ['#Shorts', '#x']);
  const text = formatBrief(b!, { kind: 'short', title: 'Title' }, 'a1');
  assert.match(text, /SHORT IDEA #a1: Title/);
  assert.match(text, /1\. 0:00 \| "v1"\n   Prompt: p1\n   Text: t1/);
  assert.match(text, /Kuch post nahi hua/);
});

test('chunkText splits on line ends under the limit', () => {
  const t = Array.from({ length: 40 }, (_, i) => `line ${i} ${'x'.repeat(100)}`).join('\n');
  const parts = chunkText(t, 1000);
  assert.ok(parts.length > 3 && parts.every((p) => p.length <= 1000));
  assert.equal(parts.join('\n'), t);
});

test('pickIdea: by id, by list number, or alternating kind by day', () => {
  const bank = [idea({ id: 'a1', kind: 'short' }), idea({ id: 'b2', kind: 'long', title: 'L' }), idea({ id: 'c3', kind: 'short', status: 'sent' })];
  assert.equal(pickIdea(bank, 'b2')?.id, 'b2');
  assert.equal(pickIdea(bank, '#b2')?.id, 'b2');
  assert.equal(pickIdea(bank, '2')?.id, 'b2'); // numbering counts only new ideas, like formatBank
  assert.equal(pickIdea(bank, '', 'long')?.id, 'b2');
  assert.equal(pickIdea(bank, '', 'short')?.id, 'a1');
  assert.equal(pickIdea([idea({ status: 'sent' })]), null);
  assert.match(formatBank(bank), /^1\. \[Short\] T[\s\S]*2\. \[Long\] L/);
});

test('jobs: research at night, idea in the morning, each once', () => {
  const p = (min: number) => ({ day: '2026-12-08', dow: 2, min });
  const name = (x: ReturnType<typeof pickDueJob>) => x?.job.name ?? null;
  assert.equal(name(pickDueJob(p(59), new Set(), {}, new Set())), null);
  assert.equal(name(pickDueJob(p(60), new Set(), {}, new Set())), 'ytlab');
  assert.equal(name(pickDueJob(p(60), new Set(), { job_ytlab: 'off' }, new Set())), null);
  assert.equal(name(pickDueJob(p(8 * 60), new Set(), {}, new Set(['ytlab']))), 'ytidea');
  assert.equal(name(pickDueJob(p(8 * 60), new Set(), {}, new Set(['ytlab', 'ytidea']))), null);
  assert.equal(name(pickDueJob(p(8 * 60 + 30), new Set(), {}, new Set(['ytlab', 'ytidea']))), 'morning');
});

test('intents: today\'s idea and idea research shortcuts', () => {
  assert.deepEqual(quickIntent('aaj ka idea'), { kind: 'tool', name: 'studio_idea_brief', args: {} });
  assert.deepEqual(quickIntent('naya youtube video idea do'), { kind: 'tool', name: 'studio_idea_brief', args: {} });
  assert.deepEqual(quickIntent('naye ideas research karo'), { kind: 'tool', name: 'studio_idea_lab', args: {} });
  assert.equal(quickIntent('aaj ka mausam'), null);
});

// ---------------------------------------------------------------- end to end: night research -> morning brief (Google and the AI are stubbed)
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { setSetting, getSetting } from '../src/db.ts';
import { encrypt } from '../src/security/crypto.ts';
import { fridayTick } from '../src/friday/tick.ts';
import { loadBank, loadBossNiche, researchIdeas, savedBrief } from '../src/ai/ytlab.ts';
import { getTool } from '../src/tools/registry.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
async function rig() {
  const { D1 } = makeDb();
  const env = makeEnv(D1, { GROQ_API_KEY: 'g', GROQ_MODEL: 'm', TOKEN_ENC_KEY: KEY, GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' } as any);
  await setSetting(env, 'quiet_start', 'off');
  await setSetting(env, 'g_access', await encrypt(KEY, 'AT'));
  await setSetting(env, 'g_access_exp', String(Date.now() + 3_600_000));
  await setSetting(env, 'g_refresh', await encrypt(KEY, 'RT'));
  const replies: string[] = [];
  const answers = [
    { niche: 'Hindi tech tips', audience: 'Indian phone users', works: 'short how-tos', gaps: 'no long explainers', seeds: ['phone tips', 'android tricks'] },
    { ideas: [
      { kind: 'short', title: 'Phone ki battery 2x chalao', hook: 'Ye ek setting badlo', angle: 'ek setting', keyword: 'battery tips', why: 'sabko chahiye' },
      { kind: 'long', title: 'Android ke 10 chhupe features', hook: 'Aapko ye pata nahi', angle: 'testing ke saath', keyword: 'android tricks', why: 'search demand' },
      { kind: 'short', title: 'WhatsApp ka chhupa trick', hook: 'Sirf 10 second', angle: 'ek trick', keyword: 'whatsapp trick', why: 'viral' },
    ] },
    { title: 'Phone ki battery 2x chalao', alt_titles: ['a', 'b', 'c'], hook: 'Ye ek setting badlo', style: 'bright flat illustration', scenes: [{ time: '0:00', voice: 'Suno', visual: 'phone close-up', text: 'Battery?' }, { time: '0:10', voice: 'Ye karo', visual: 'settings screen' }], music: 'upbeat', thumbnail_text: '2X BATTERY', thumbnail_prompt: 'phone with battery', description: 'D', tags: ['battery', 'tips'], hashtags: ['#Shorts'], pinned: 'Kaunsa phone?', cta: 'Subscribe', tips: ['shaam 6 baje'] },
  ];
  const f = stubFetch({
    'api.groq.com': () => ({ choices: [{ message: { content: JSON.stringify(answers[replies.push('x') - 1]) } }] }),
    'youtube/v3/channels': { items: [{ id: 'UC1', snippet: { title: 'Tech Boss', publishedAt: '2020-01-01T00:00:00Z' }, statistics: { subscriberCount: '120', viewCount: '5000', videoCount: '2' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } }, brandingSettings: { channel: { description: 'Phone tips', keywords: 'phone' } } }] },
    'youtube/v3/playlistItems': { items: [{ contentDetails: { videoId: 'vid00000001' } }, { contentDetails: { videoId: 'vid00000002' } }] },
    'youtube/v3/videos': { items: [
      { id: 'vid00000001', snippet: { title: 'Phone slow? Ye karo', description: '', tags: [], publishedAt: '2026-11-01T00:00:00Z', categoryId: '28' }, statistics: { viewCount: '900', likeCount: '50', commentCount: '4' }, contentDetails: { duration: 'PT40S' }, status: { privacyStatus: 'public' } },
      { id: 'vid00000002', snippet: { title: 'Best apps', description: '', tags: [], publishedAt: '2026-10-01T00:00:00Z', categoryId: '28' }, statistics: { viewCount: '100', likeCount: '5', commentCount: '0' }, contentDetails: { duration: 'PT8M10S' }, status: { privacyStatus: 'public' } },
    ] },
    'youtube/v3/search': { items: [{ id: { videoId: 'vid00000001' }, snippet: { channelTitle: 'Rival Ch' } }, { id: { videoId: 'vid00000002' }, snippet: { channelTitle: 'Rival 2' } }] },
    'suggestqueries.google.com': ['q', ['phone tips hindi', 'phone tips 2026']],
  });
  return { env, f, replies };
}

test('night research fills the bank without messaging; morning sends one full brief and removes it from the bank', async () => {
  const { env, f } = await rig();
  const IST = (h: number, m: number) => Date.parse('2026-12-08T00:00:00Z') - 19_800_000 + (h * 60 + m) * 60_000;
  // 01:00 IST: research, silent
  const ran = await fridayTick(env, IST(1, 0));
  assert.deepEqual(ran, ['ytlab']);
  assert.equal(f.sent.length, 0);
  assert.equal((await loadBank(env)).length, 3);
  // 08:00 IST: the idea of the day goes out (Dec 8 2026 is an even day count? pickIdea falls back to any new idea)
  const ran2 = await fridayTick(env, IST(8, 0));
  assert.deepEqual(ran2, ['ytidea']);
  assert.ok(f.sent.length >= 1 && f.sent[0].text.includes('Aaj ka YouTube idea'));
  assert.match(f.sent.map((s) => s.text).join('\n'), /MASTER STYLE[\s\S]*Prompt: phone close-up/);
  assert.equal((await loadBank(env)).length, 2);
  assert.ok(((await getSetting(env, 'yt_lab_used')) ?? '').length > 5); // the title is remembered so it is never proposed again
  // not twice on the same day
  assert.deepEqual(await fridayTick(env, IST(8, 5)), []);
  f.restore();
});

test('tools: idea lab and idea brief are registered L1; saved brief is re-shown by id', async () => {
  const { env, f } = await rig();
  assert.equal(getTool('studio_idea_lab')?.level, 'L1');
  assert.equal(getTool('studio_idea_brief')?.level, 'L1');
  const lab = await getTool('studio_idea_lab')!.run(env, {});
  assert.match(lab, /Hindi tech tips[\s\S]*1\. \[Short\]/);
  const brief = await getTool('studio_idea_brief')!.run(env, { idea: '1' });
  const id = /IDEA #([a-z0-9]+):/.exec(brief)![1];
  assert.equal(await getTool('studio_idea_brief')!.run(env, { idea: id }), await savedBrief(env, id));
  f.restore();
});

test('inactive channel: research still works, relies on rivals + search, and Boss\'s own niche overrides the guess', async () => {
  const { env, f } = await rig();
  const r = await researchIdeas(env, {});
  assert.equal(r.inactive, true); // only 2 videos found
  assert.ok(r.winners >= 1);
  assert.equal(r.ideas.length, 3);
  const set = await getTool('studio_niche_set')!.run(env, { niche: 'Hindi cricket analysis', language: 'hi' });
  assert.match(set, /Niche save: Hindi cricket analysis/);
  assert.equal((await loadBank(env)).length, 0); // ideas made for the old niche are gone
  assert.match(await getTool('studio_niche_set')!.run(env, {}), /Hindi cricket analysis/);
  assert.equal((await loadBossNiche(env))?.language, 'hi');
  f.restore();
});

test('no channel at all: a clear ask for the niche, or works with the niche given', async () => {
  const { env, f } = await rig();
  f.restore();
  const g = stubFetch({ 'youtube/v3/channels': { items: [] }, 'youtube/v3/playlistItems': { items: [] }, 'api.groq.com': () => ({ choices: [{ message: { content: '{}' } }] }) });
  await assert.rejects(() => researchIdeas(env, {}), /niche/i);
  g.restore();
});
