#!/usr/bin/env node
// KIRA eval runner. Sends each case in evals/cases/*.json to POST /app/eval on a running Worker (dry run: reads only, saves nothing),
// grades the answer with evals/grade.mjs, prints a report and saves it to evals/results/.
//
//   KIRA_URL=https://kira.<you>.workers.dev KIRA_TOKEN=<device token> node scripts/eval.mjs [options]
//   --tags a,b        only cases with one of these tags      --ids x,y     only these case ids
//   --limit N         first N cases (cheap smoke run)         --sample N    N random cases
//   --persona NAME    run every case as friday|jarvis|edith (default: the case's own, else none)
//   --compare-reflect run each case with and without the reflection pass and report where it helped or hurt (2x the AI calls)
//   --baseline FILE   fail (exit 1) if a case that passed in FILE fails now      --min-rate 0.8   fail below this pass rate
//   --judge           also grade cases that have expect.judge with one extra cheap AI call each (open answers no regex can check)
//   --delay MS        pause between cases (default 1500, keeps the free AI quota calm)
// Token: dashboard > Devices > "Naya device code", pair once, copy the token from the browser (or POST /app/pair).
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gradeLive, summarize, compare } from '../evals/grade.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const URL_ = String(process.env.KIRA_URL || '').replace(/\/$/, ''), TOKEN = process.env.KIRA_TOKEN || '';
if (!URL_ || !TOKEN) { console.error('Set KIRA_URL and KIRA_TOKEN (see the header of scripts/eval.mjs).'); process.exit(2); }

const dir = fileURLToPath(new URL('../evals/cases/', import.meta.url));
let cases = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => { const j = JSON.parse(readFileSync(dir + f, 'utf8')); return Array.isArray(j) ? j : j.cases || []; });
const tags = String(arg('tags', '')).split(',').filter(Boolean), ids = String(arg('ids', '')).split(',').filter(Boolean);
// offline-only cases (shortcut / routing without a model) are covered by `npm test`; live runs need something the model decides
cases = cases.filter((c) => !c.tags?.includes('fast') && !(c.expect && Object.keys(c.expect).every((k) => k === 'route')));
if (tags.length) cases = cases.filter((c) => c.tags?.some((t) => tags.includes(t)));
if (ids.length) cases = cases.filter((c) => ids.includes(c.id));
if (arg('sample')) cases = [...cases].sort(() => Math.random() - 0.5).slice(0, Number(arg('sample')));
if (arg('limit')) cases = cases.slice(0, Number(arg('limit')));
const cmpR = !!arg('compare-reflect', false), useJudge = !!arg('judge', false), delay = Number(arg('delay', 1500)), forced = arg('persona', '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One extra AI call: does the answer meet the case's plain-language criterion? -> { pass, reason, infra } */
async function judge(c, say) {
  const res = await fetch(URL_ + '/app/eval/judge', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ question: c.prompt, answer: say, criterion: c.expect.judge }), signal: AbortSignal.timeout(40_000) });
  if (!res.ok) return { pass: false, reason: 'HTTP ' + res.status, infra: true };
  return res.json();
}

async function ask(c, reflect) {
  const res = await fetch(URL_ + '/app/eval', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ text: c.prompt, persona: forced || c.persona || null, reflect, history: c.history || (c.prev ? [{ role: 'user', content: c.prev }] : undefined) }), signal: AbortSignal.timeout(60_000) });
  if (res.status === 401) { console.error('401: KIRA_TOKEN is wrong or revoked.'); process.exit(2); }
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

console.log(`Running ${cases.length} cases against ${URL_}${cmpR ? ' (with and without reflection)' : ''}. About ${cases.length * (cmpR ? 6 : 3)} AI calls${useJudge ? ' (+1 per judged case)' : ''}.\n`);
const rows = [], flips = [];
for (const c of cases) {
  let row;
  try {
    const r = await ask(c, true); const g = gradeLive(c, r);
    if (useJudge && c.expect?.judge && !g.infra) {
      const j = await judge(c, r.say);
      if (j.infra) g.note = 'judge skipped: ' + j.reason; else if (!j.pass) { g.pass = false; g.failures.push('judge: ' + j.reason); }
    }
    row = { id: c.id, tags: c.tags, prompt: c.prompt, ...g, say: r.say, meta: r.meta };
    if (cmpR && !g.infra) {
      await sleep(delay);
      const r2 = await ask(c, false); const g2 = gradeLive(c, r2);
      row.noReflect = { pass: g2.pass, say: r2.say, failures: g2.failures };
      if (!g2.infra && g.pass !== g2.pass) flips.push({ id: c.id, reflectionHelped: g.pass });
    }
  } catch (e) { row = { id: c.id, tags: c.tags, prompt: c.prompt, pass: false, infra: true, failures: ['request failed: ' + e.message] }; }
  rows.push(row);
  console.log(`${row.infra ? 'SKIP' : row.pass ? 'PASS' : 'FAIL'}  ${c.id.padEnd(14)} ${c.prompt.slice(0, 50)}${row.pass || row.infra ? '' : '\n      -> ' + row.failures.join('\n      -> ')}`);
  if (c.observed_bad && !row.infra) console.log(`      was: ${c.observed_bad.answer.slice(0, 90)}\n      now: ${String(row.say).slice(0, 90)}`);
  await sleep(delay);
}

const sum = summarize(rows);
console.log(`\n== ${sum.pass}/${sum.n} passed (${(sum.rate * 100).toFixed(0)}%)${sum.infra ? `, ${sum.infra} skipped (AI unavailable)` : ''}`);
for (const [t, v] of Object.entries(sum.by).sort()) console.log(`   ${t.padEnd(10)} ${v.pass}/${v.n}`);
if (flips.length) console.log(`\nReflection pass: helped ${flips.filter((f) => f.reflectionHelped).length}, hurt ${flips.filter((f) => !f.reflectionHelped).length}  ${flips.map((f) => (f.reflectionHelped ? '+' : '-') + f.id).join(' ')}`);

mkdirSync(fileURLToPath(new URL('../evals/results/', import.meta.url)), { recursive: true });
const out = fileURLToPath(new URL(`../evals/results/${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url));
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), url: URL_, summary: sum, flips, rows }, null, 1));
console.log('Saved ' + out);

let bad = false;
if (arg('baseline')) {
  const b = JSON.parse(readFileSync(String(arg('baseline')), 'utf8'));
  const { regressions, improvements } = compare(Object.fromEntries(b.rows.filter((r) => !r.infra).map((r) => [r.id, r.pass])), Object.fromEntries(rows.filter((r) => !r.infra).map((r) => [r.id, r.pass])));
  console.log(`vs baseline: ${improvements.length} fixed, ${regressions.length} regressed ${regressions.join(' ')}`);
  if (regressions.length) bad = true;
}
if (arg('min-rate') && sum.rate < Number(arg('min-rate'))) { console.log(`Pass rate below ${arg('min-rate')}`); bad = true; }
process.exit(bad ? 1 : 0);
