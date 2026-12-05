// v3.4 "language" round: Boss's own way of talking (Devanagari, Hinglish spellings, spoken numbers, typos, regional languages) is understood in plain code first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeEnv, stubFetch } from './helpers.ts';
import { aliasStocks, canonLead, canonicalApp, canonicalHinglish, detectLang, editDistance, expandSearchTokens, fixTypos, langHint, normalizeForMatch, romanizeCommands, spokenNumbers, wordToNumber } from '../src/lib/lang.ts';
import { parseWhen, whenHint } from '../src/lib/when.ts';
import { approvalWord, cleanUtterance, quickIntent } from '../src/brain/intents.ts';
import { routeAgent } from '../src/brain/router.ts';
import { parseQuickEntry } from '../src/life/logic.ts';
import { handleText } from '../src/brain/agent.ts';
import { addFact, searchFacts } from '../src/memory/memory.ts';
import { setSetting } from '../src/db.ts';

test('spokenNumbers: Hindi, Hinglish, Devanagari and English number words become digits', () => {
  const cases: [string, string][] = [
    ['kharcha do sau chai', 'kharcha 200 chai'], ['kharcha dhai hazaar petrol', 'kharcha 2500 petrol'], ['saade teen sau', '350'], ['sava sau', '125'], ['paune do sau', '175'],
    ['dedh lakh', '150000'], ['2 lakh', '200000'], ['1.5 lakh', '150000'], ['paanch sau pachas', '550'], ['ek hazaar do sau', '1200'], ['do lakh pachas hazaar', '250000'],
    ['ek sau paanch rupaye', '105 rupaye'], ['pachas rupaye', '50 rupaye'], ['bees', '20'], ['पाँच सौ', '500'], ['दो हज़ार पाँच सौ', '2500'], ['साढ़े तीन सौ', '350'],
    ['two hundred fifty', '250'], ['twenty-five rupees', '25 rupees'], ['mujhe do sau rupaye de do', 'mujhe 200 rupaye de do'], ['kharcha ₹2 hazaar, chai', 'kharcha ₹2000, chai'], ['kharcha २०० chai', 'kharcha 200 chai'],
  ];
  for (const [i, o] of cases) assert.equal(spokenNumbers(i), o, i);
  // ordinary words that look like numbers are left alone
  for (const t of ['kar do', 'ek baar dekho', 'do teen din', 'ek naya reel', 'kharcha 200 chai', 'mere saath chalo', 'one more time', 'tera ek kaam hai', 'sau rupaye', 'kharcha 200 sau']) assert.equal(spokenNumbers(t), t, t);
  assert.equal(spokenNumbers('paanch baje', true), '5 baje'); assert.equal(spokenNumbers('paanch baje'), 'paanch baje');
  assert.equal(wordToNumber('pachas'), 50); assert.equal(wordToNumber('पाँच'), 5); assert.equal(wordToNumber('chai'), null);
});

test('romanizeCommands / canonicalHinglish / fixTypos / canonLead: matching helpers', () => {
  assert.equal(romanizeCommands('मेरे टास्क दिखा दो'), 'mere task dikhao');
  assert.equal(romanizeCommands('रिलायंस का भाव बताओ'), 'रिलायंस ka bhav batao');
  assert.equal(canonicalHinglish('mere tasks dikha do'), 'mere tasks dikhao');
  assert.equal(canonicalHinglish('portfoilo dikhaiye'), 'portfolio dikhao');
  assert.equal(canonicalHinglish('mere remainders btao'), 'mere reminders batao');
  assert.equal(canonicalHinglish('port folio dikhao'), 'portfolio dikhao');
  assert.equal(fixTypos('portfoilo dikhoa'), 'portfolio dikhao');
  assert.equal(fixTypos('wathclist dikhao'), 'watchlist dikhao');
  assert.equal(fixTypos('hello kya haal hai'), 'hello kya haal hai'); // ordinary words are never "repaired"
  assert.equal(editDistance('dikhao', 'dikhoa'), 1);
  assert.equal(canonLead('kharchaa 200 chai'), 'kharcha 200 chai'); assert.equal(canonLead('खर्चा 200 चाय'), 'kharcha 200 चाय'); assert.equal(canonLead('note milk lena'), 'note milk lena');
  assert.equal(normalizeForMatch('रिलायंस का भाव बताओ'), 'reliance ka bhav batao');
});

test('cleanUtterance and approvalWord: more wake spellings and Hindi / Devanagari yes-no phrases', () => {
  assert.equal(cleanUtterance('Hey Kyra, mera portfolio dikhaiye'), 'mera portfolio dikhaiye'.replace(' dikhaiye', ' dikhaiye'));
  assert.equal(cleanUtterance('Keira zara mere tasks dikhao sir'), 'mere tasks dikhao');
  for (const t of ['हाँ भेज दो', 'manzoor hai', 'Kira, approve kijiye', 'ji haan approve kar do', 'मंज़ूर है', 'go ahead']) assert.equal(approvalWord(t), 'approve', t);
  for (const t of ['rehne do', 'नहीं भेजो', 'रद्द करो', 'mat bhejo', 'cancel kar do', 'nahi bhej']) assert.equal(approvalWord(t), 'reject', t);
  for (const t of ['haan', 'ok', 'nahi', 'kal subah 6 baje alarm laga do', 'bhej do mummy ko ek mail']) assert.equal(approvalWord(t), null, t);
});

test('quickIntent: Devanagari commands, spelling variants, typos and spoken amounts reach plain code (no AI)', () => {
  assert.deepEqual(quickIntent('मेरे टास्क दिखा दो'), { kind: 'cmd', text: '/tasks' });
  assert.deepEqual(quickIntent('mere tasks dikhaiye'), { kind: 'cmd', text: '/tasks' });
  assert.deepEqual(quickIntent('portfoilo dikhoa'), { kind: 'cmd', text: '/portfolio' });
  assert.deepEqual(quickIntent('वॉचलिस्ट दिखाओ'), { kind: 'cmd', text: '/watchlist' });
  assert.deepEqual(quickIntent('रिलायंस का भाव बताओ'), { kind: 'cmd', text: '/quote RELIANCE' });
  assert.deepEqual(quickIntent('state bank ka bhaav'), { kind: 'cmd', text: '/quote SBIN' });
  assert.deepEqual(quickIntent('एसबीआई का भाव'), { kind: 'cmd', text: '/quote SBIN' });
  assert.equal(quickIntent('dollar ka bhav'), null); assert.equal(quickIntent('sone ka rate'), null); // currency / gold are not NSE symbols
  assert.deepEqual(quickIntent('kitney baaje hain'), { kind: 'tool', name: 'get_time', args: {} });
  assert.deepEqual(quickIntent('व्हाट्सऐप खोलो'), { kind: 'tool', name: 'phone_open_app', args: { name: 'WhatsApp' } });
  assert.deepEqual(quickIntent('watsapp kholo'), { kind: 'tool', name: 'phone_open_app', args: { name: 'WhatsApp' } });
  assert.deepEqual(quickIntent('camera khol do'), { kind: 'tool', name: 'phone_open_app', args: { name: 'camera' } });
  for (const t of ['kharcha do sau chai', 'kharchaa 200 chai', 'खर्चा दो सौ चाय', 'Hey Kyra, kharcha dhai hazaar petrol kijiye']) assert.equal(quickIntent(t)?.kind, 'quick', t);
  assert.deepEqual(parseQuickEntry('kharcha do sau chai'), { kind: 'expense', amount: 200, category: 'food', note: 'chai' });
  assert.equal((parseQuickEntry('kharcha dhai hazaar petrol') as any).amount, 2500);
  assert.equal((parseQuickEntry('खर्चा दो सौ चाय') as any).amount, 200);
  assert.equal((parseQuickEntry('kharcha 200 kapde') as any).amount, 200); // a word after the number is not a number
  assert.equal((parseQuickEntry('note dhai sau gram aata lena') as any).text, 'dhai sau gram aata lena'); // notes keep the words Boss said
  assert.equal(quickIntent('hello kya haal hai'), null);
});

test('routeAgent: spelling variants and Devanagari command words still find the right specialist', () => {
  assert.equal(routeAgent('mera kharchaa kitna hua'), 'life');
  assert.equal(routeAgent('portfoilo ka haal batao'), 'stock');
  assert.equal(routeAgent('वॉचलिस्ट में क्या है'), 'stock');
  assert.equal(routeAgent('मेरे पैसे कहाँ गए'), 'life');
  assert.equal(routeAgent('ipo ka kya scene hai'), 'stock');
  assert.equal(routeAgent('hello kaisi ho'), 'general');
});

test('detectLang / langHint: script and word based guess of the language', () => {
  const g = (t: string) => detectLang(t).lang;
  assert.equal(g('kal subah meeting hai'), 'hinglish'); assert.equal(g('mera portfolio dikhao yaar'), 'hinglish'); assert.equal(g('torch chalu karo'), 'hinglish');
  assert.equal(g('what is my balance'), 'en'); assert.equal(g('what time is it kal'), 'en'); assert.equal(g('open whatsapp'), 'en');
  assert.equal(g('मेरा पोर्टफोलियो'), 'hi'); assert.equal(g('मला काय करायचे आहे'), 'mr'); assert.equal(g('हमार कइसन बा'), 'bho');
  assert.equal(g('tusi kithe ho'), 'pa'); assert.equal(g('ki haal ae paaji'), 'pa'); assert.equal(g('ਮੈਂ ਠੀਕ ਹਾਂ'), 'pa'); assert.equal(g('hamar kaisan ba'), 'bho');
  assert.equal(g('ami tumi kemon acho'), 'bn'); assert.equal(g('আমি ভালো আছি'), 'bn'); assert.equal(g('நான் நலம்'), 'ta'); assert.equal(g('నేను బాగున్నాను'), 'te'); assert.equal(g('હું મજામાં છું'), 'gu');
  assert.deepEqual(detectLang('tusi kithe ho'), { lang: 'pa', roman: true });
  assert.match(langHint('ami tumi kemon acho'), /Bengali/); assert.match(langHint('what is my balance'), /English/); assert.match(langHint('mera portfolio dikhao'), /Hinglish/);
});

test('aliasStocks / canonicalApp / expandSearchTokens', () => {
  assert.equal(aliasStocks('state bank of india ka bhav'), 'sbin ka bhav'); assert.equal(aliasStocks('रिलायंस का भाव'), 'reliance का भाव'); assert.equal(aliasStocks('l&t ka bhav'), 'lt ka bhav');
  assert.equal(aliasStocks('hello world'), 'hello world');
  assert.equal(canonicalApp('व्हाट्सएप'), 'WhatsApp'); assert.equal(canonicalApp('watsapp'), 'WhatsApp'); assert.equal(canonicalApp('Spotifyy'), 'Spotify');
  assert.equal(canonicalApp('whatsapp'), 'whatsapp'); assert.equal(canonicalApp('YouTube'), 'YouTube'); assert.equal(canonicalApp('Hazratganj'), 'Hazratganj'); // correct or unknown names pass through
  const e = expandSearchTokens(['kharcha', 'mummy']);
  for (const w of ['expense', 'खर्च', 'maa', 'मम्मी']) assert.ok(e.includes(w), w);
  assert.deepEqual(expandSearchTokens(['xyzzy']), ['xyzzy']);
});

// "now" = Fri 04 Dec 2026, 15:45 IST
const NOW = Date.UTC(2026, 11, 4, 10, 15);
test('parseWhen: Indian time phrases become one exact IST time', () => {
  const iso = (t: string) => parseWhen(t, NOW)?.iso ?? null;
  const cases: [string, string | null][] = [
    ['kal subah 6 baje', '2026-12-05T06:00:00+05:30'], ['kal shaam saade 5 baje', '2026-12-05T17:30:00+05:30'], ['aaj raat 9 baje', '2026-12-04T21:00:00+05:30'],
    ['10 minute baad', '2026-12-04T15:55:00+05:30'], ['dedh ghante baad', '2026-12-04T17:15:00+05:30'], ['in 2 hours', '2026-12-04T17:45:00+05:30'], ['aadha ghanta baad', '2026-12-04T16:15:00+05:30'], ['das minute mein', '2026-12-04T15:55:00+05:30'],
    ['parso dopahar dhai baje', '2026-12-06T14:30:00+05:30'], ['sava teen baje', '2026-12-05T15:15:00+05:30'], ['paune do baje', '2026-12-05T13:45:00+05:30'], ['dedh baje', '2026-12-05T13:30:00+05:30'],
    ['shukravar subah 9 baje', '2026-12-11T09:00:00+05:30'], ['monday 9 am', '2026-12-07T09:00:00+05:30'], ['agle somvar 10 baje', '2026-12-07T10:00:00+05:30'], ['9 pm', '2026-12-04T21:00:00+05:30'],
    ['5 baje', '2026-12-04T17:00:00+05:30'], ['kal 5 baje', '2026-12-05T17:00:00+05:30'], ['raat 10:30 baje', '2026-12-04T22:30:00+05:30'], ['kal raat 12 baje', '2026-12-06T00:00:00+05:30'], ['kal raat 2 baje', '2026-12-06T02:00:00+05:30'],
    ['kal dopahar 12 baje', '2026-12-05T12:00:00+05:30'], ['2 din baad subah 9 baje', '2026-12-06T09:00:00+05:30'], ['25 december subah 10 baje', '2026-12-25T10:00:00+05:30'],
    ['5 bajkar 10 minute par kal', '2026-12-05T17:10:00+05:30'], ['kal shaam 5 bajne mein 10 minute', '2026-12-05T16:50:00+05:30'], ['kal subah', '2026-12-05T08:00:00+05:30'],
    ['परसों सुबह साढ़े सात बजे', '2026-12-06T07:30:00+05:30'], ['कल शाम पाँच बजे', '2026-12-05T17:00:00+05:30'], ['kal subah saat baje uthna hai', '2026-12-05T07:00:00+05:30'],
    // not a time request
    ['aaj ka plan dikhao', null], ['kitne baje hain', null], ['kal maine 200 kharch kiye', null], ['kal', null], ['aaj subah 7 baje', null],
  ];
  for (const [t, want] of cases) assert.equal(iso(t), want, t);
  assert.equal(parseWhen('kal subah 6 baje', NOW)?.assumed, false); assert.equal(parseWhen('5 baje', NOW)?.assumed, true);
  assert.match(whenHint('kal shaam saade 5 baje yaad dilana', NOW), /2026-12-05T17:30:00\+05:30/); assert.equal(whenHint('mera portfolio dikhao', NOW), '');
});

async function setup(gemini: unknown) {
  const { D1, db } = makeDb();
  const env = makeEnv(D1, { GEMINI_API_KEY: 'k' } as any);
  await setSetting(env, 'quiet_start', 'off');
  const bodies: string[] = [];
  const real = globalThis.fetch;
  const f = stubFetch({ generativelanguage: () => gemini });
  const stubbed = globalThis.fetch;
  globalThis.fetch = (async (i: any, init?: any) => { if (String(i).includes('generateContent')) bodies.push(String(init?.body ?? '')); return stubbed(i, init); }) as typeof fetch;
  return { env, db, f, bodies, restore: () => { globalThis.fetch = real; } };
}
const say = (s: string) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say: s, tool: null, remember: [] }) }] } }] });

test('handleText: the AI prompt carries the language and the exact time; the expense shortcut takes spoken amounts with no AI call', async () => {
  const { env, db, f, bodies, restore } = await setup(say('theek hai Boss'));
  try {
    await handleText(env, 'app', 'kal shaam saade 5 baje doctor ko call yaad dilana');
    assert.equal(bodies.length, 1);
    assert.match(bodies[0], /UNDERSTAND:/); assert.match(bodies[0], /LANGUAGE NOW: .*Hinglish/); assert.match(bodies[0], /TIME HINT: .*T17:30:00\+05:30/);
    await handleText(env, 'app', 'ami tumi kemon acho');
    assert.match(bodies[1], /Bengali/);
    const r = await handleText(env, 'app', 'Kira, kharcha do sau chai please');
    assert.match(r.text, /200/); assert.equal(bodies.length, 2); // no third AI call
    assert.equal((db.prepare('SELECT amount FROM expenses').get() as any).amount, 200);
  } finally { restore(); f.restore(); }
});

test('searchFacts: words that mean the same find the fact (maa = mummy, janamdin = birthday, kharchaa = expense)', async () => {
  const { env, restore } = await setup(say('ok'));
  try {
    await addFact(env, 'Boss ki mummy ka birthday 12 March ko hai', 'fact', 'user');
    await addFact(env, 'Boss ka monthly expense budget 30000 hai', 'fact', 'user');
    assert.match((await searchFacts(env, 'maa ka janamdin kab hai', 3)).map((x) => x.text).join('|'), /12 March/);
    assert.match((await searchFacts(env, 'mera kharchaa kitna hai', 3)).map((x) => x.text).join('|'), /budget 30000/);
  } finally { restore(); }
});
