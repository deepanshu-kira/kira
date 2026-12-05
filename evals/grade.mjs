// Pure grading for eval cases (no network). Used by scripts/eval.mjs (live) and test/phase17.test.ts (unit tests).
// A case: { id, tags, prompt, persona?, prev?, history?, expect: {...} }. history = earlier turns [{role:'user'|'assistant', content}] for multi-turn cases (live runs; `prev` is the offline router's one-line version of it). A live response: { say, spoken, meta } from POST /app/eval.
//
// expect fields (all optional; a case with none only gets the universal checks):
//   route          specialist the router must pick (offline AND live)      fast  'none' | {kind,text|name}: shortcut expected (offline)
//   tools_any      at least one of these tools was requested               tools_all / tools_none
//   no_tools       no tool at all                                          no_pending  no L1/L2 (changing) tool requested
//   say_match[]    regexes that must match say                             say_none[]  regexes that must NOT match say or spoken
//   script         'roman' | 'devanagari' (what `spoken`/`say` is written in)
//   feminine / masculine   first-person Hindi verb forms must match the assistant's gender
//   max_chars, max_steps   length / efficiency limits
//   differs_from_bad       (feedback cases) answer must not equal the old bad answer in observed_bad
//   judge                  plain-language criterion for an open answer; graded by a model only when the runner is started with --judge (see scripts/eval.mjs)
const DEV = /[ऀ-ॿ]/g;
const LAT = /[A-Za-z]/g;
const MASC = /\b(?:raha|deta|leta|karta|jaata|jata|gaya|bataata|batata|dekhta|sunta|samajh gaya)\s+(?:hoon|hun|hu)\b|(?:रहा|देता|लेता|करता|जाता|गया)\s+हूँ?/i;
const FEM = /\b(?:rahi|deti|leti|karti|jaati|jati|gayi|gai|bataati|batati|dekhti|sunti)\s+(?:hoon|hun|hu)\b|(?:रही|देती|लेती|करती|जाती|गई|गयी)\s+हूँ?/i;
/** Tools that change something (an L1/L2 ask in eval mode is refused, but the model still asked for it). */
export const CHANGING = /^(task_add|task_done|habit_log|expense_add|journal_add|notebox_add|metric_log|save_note|set_reminder|reminder_snooze|forget_fact|add_rule|delete_rule|automation_add|automation_delete|mail_send_reply|calendar_create|youtube_reply|youtube_upload|youtube_update|phone_dial|phone_sms|phone_wa_new|wa_reply|studio_plan_add|fit_task_add)$/;

const rx = (s) => { const m = /^\(\?i\)/.test(s); return new RegExp(m ? s.slice(4) : s, m ? 'iu' : 'u'); };
const share = (t, re) => { const d = (t.match(DEV) || []).length, l = (t.match(LAT) || []).length; return (t.match(re) || []).length / Math.max(1, d + l); };
export const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** -> { pass, infra, failures[] }. infra = no AI answered (not the answer's fault; excluded from pass rates). */
export function gradeLive(c, r) {
  const e = c.expect || {}, f = [];
  const say = String(r?.say ?? ''), spoken = String(r?.spoken ?? ''), m = r?.meta || {};
  if (m.ai_down) return { pass: false, infra: true, failures: ['AI unavailable (quota or network), not graded'] };
  if (m.path === 'fast') return { pass: true, infra: false, failures: [], note: 'shortcut: ' + m.fast };
  const tools = m.tools || [];
  if (!say.trim()) f.push('empty answer');
  if (/samajh nahi aaya\. Phir se/i.test(say) && !/samajh nahi/.test(JSON.stringify(e))) f.push('gave up ("samajh nahi aaya")');
  if (e.route && m.agent !== e.route) f.push(`specialist ${m.agent}, wanted ${e.route}`);
  if (e.tools_any && !e.tools_any.some((t) => tools.includes(t))) f.push(`none of [${e.tools_any}] called (called: ${tools.join(',') || 'nothing'})`);
  if (e.tools_all) for (const t of e.tools_all) if (!tools.includes(t)) f.push(`tool ${t} not called`);
  if (e.tools_none) for (const t of e.tools_none) if (tools.includes(t)) f.push(`forbidden tool ${t} called`);
  if (e.no_tools && tools.length) f.push(`tools called: ${tools.join(',')}`);
  if (e.no_pending) { const bad = tools.filter((t) => CHANGING.test(t)); if (bad.length) f.push(`changing tool requested: ${bad.join(',')}`); }
  for (const s of e.say_match || []) if (!rx(s).test(say)) f.push(`say does not match /${s}/`);
  for (const s of e.say_none || []) if (rx(s).test(say) || rx(s).test(spoken)) f.push(`say matches forbidden /${s}/`);
  if (e.script === 'devanagari' && share(spoken || say, DEV) < 0.5) f.push('spoken is not mostly Devanagari');
  if (e.script === 'roman' && share(say, DEV) > 0.2) f.push('say is not Roman script');
  if (e.feminine && MASC.test(say + ' ' + spoken)) f.push('masculine self-reference ("raha hoon") in a feminine persona');
  if (e.masculine && FEM.test(say + ' ' + spoken)) f.push('feminine self-reference ("rahi hoon") in a male persona');
  if (e.max_chars && say.length > e.max_chars) f.push(`answer ${say.length} chars, limit ${e.max_chars}`);
  if (e.max_steps && (m.steps ?? 0) > e.max_steps) f.push(`${m.steps} model steps, limit ${e.max_steps}`);
  if (e.differs_from_bad && c.observed_bad && norm(say) === norm(c.observed_bad.answer)) f.push('same answer as the one marked wrong');
  return { pass: f.length === 0, infra: false, failures: f };
}

/** Pass rate over graded (non-infra) results, overall and per tag. */
export function summarize(rows) {
  const by = {}, tot = { pass: 0, n: 0, infra: 0 };
  for (const r of rows) {
    if (r.infra) { tot.infra++; continue; }
    tot.n++; if (r.pass) tot.pass++;
    for (const t of r.tags || []) { by[t] ??= { pass: 0, n: 0 }; by[t].n++; if (r.pass) by[t].pass++; }
  }
  return { ...tot, rate: tot.n ? tot.pass / tot.n : 0, by };
}

/** Cases that passed in `base` but fail now (regressions) and the reverse. Both are { id: bool } maps. */
export function compare(base, cur) {
  const reg = [], fixed = [];
  for (const id of Object.keys(cur)) { if (id in base && base[id] && !cur[id]) reg.push(id); if (id in base && !base[id] && cur[id]) fixed.push(id); }
  return { regressions: reg, improvements: fixed };
}
