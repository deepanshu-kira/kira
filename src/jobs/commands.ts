import type { Env } from '../types.ts';
import { setSetting } from '../db.ts';
import { cleanProfile, EMPTY, loadProfile, missingQuestions, profileSummary, saveEdits, type ProfileKey } from './profile.ts';
import { autoAppliedToday, autoText, getAutoApply, saveAutoApply } from './autoapply.ts';
import { getAutoResult, resultText, runAutoNow } from './autorun.ts';
import { alertMin, applyAll, DEFAULT_ALERT_MIN, getJob, isStatus, jobCounts, jobLine, listJobs, setStatus, setStatusMany, STATUSES, trackerText } from './store.ts';

// v5.16 Jobs commands (Telegram, dashboard command box). Plain code, no AI. Returns null when the text is not a jobs command.
export const JOBS_HELP = `Jobs (job finder KIRA ke andar hai):
/jobs - tracker + sabse acche naye jobs
/jobs new - naye jobs (match % ke hisaab se)
/jobs apply all [min%] - acche naye jobs ek saath queue mein (links ke saath). Default 60%+, 25 tak
/jobs done all - queue ke saare jobs "applied" mark karo (7 din baad follow-up yaad dilaungi)
/jobs track - jahan apply kiya woh sab aur unka haal
/job <id> applied|replied|interview|offer|rejected|ignored [note] - ek job ka status
/jobs profile - resume se bana profile + kya kuch baaki hai
/jobs profile set expected_ctc 18 LPA - ek detail bharo (notice_period, work_mode, roles, locations, skills, experience_years ...)
/jobs auto - auto apply ka haal. /jobs auto on | off | 75 (kam se kam match %) | limit 10 (roz ke max apply)
/jobs auto run - auto apply ABHI chalao (switch band ho tab bhi, sirf is baar). Result yahin aayega
/jobs auto result - pichhle auto apply ka result
/jobs alert 70 - kitne % se upar ke naye jobs par message bheju (abhi ${DEFAULT_ALERT_MIN}% default)
Resume upload aur poora profile dashboard ke Jobs tab mein hai. Wahin ek click se saare links khul jaate hain.`;

const MAX_LINKS = 10;
export const JOBS_DONE_MARKUP = { inline_keyboard: [[{ text: 'Sab applied mark karo', callback_data: 'jb:done' }]] };

export async function jobsCommand(env: Env, raw: string): Promise<string | null> {
  const text = raw.trim();
  const m = /^\/(jobs?)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  const [sub = '', ...args] = rest.split(/\s+/);
  const word = sub.toLowerCase();

  if (m[1].toLowerCase() === 'job') { // /job 12 interview optional note
    const id = Number(sub), status = (args[0] ?? '').toLowerCase();
    if (!Number.isInteger(id) || !isStatus(status)) return `Aise likho: /job <id> ${STATUSES.filter((s) => s !== 'new' && s !== 'queued').join('|')} [note]`;
    const j = await setStatus(env, id, status, args.slice(1).join(' ') || undefined);
    return j ? `#${j.id} ${j.company} (${j.title}) ab: ${j.status}` : `#${id} naam ka job nahi mila.`;
  }

  if (word === 'help') return JOBS_HELP;
  if (word === 'profile') {
    if ((args[0] ?? '').toLowerCase() === 'set') {
      const key = (args[1] ?? '') as ProfileKey, value = args.slice(2).join(' ');
      if (!Object.hasOwn(EMPTY, key) || !value) return `Aise likho: /jobs profile set <${Object.keys(EMPTY).join('|')}> <value>`;
      const clean = cleanProfile({ [key]: value });
      await saveEdits(env, clean);
      const v = (clean as any)[key];
      return `${key} = ${Array.isArray(v) ? v.join(', ') : v ?? '(khali)'}`;
    }
    const { profile } = await loadProfile(env);
    const q = missingQuestions(profile);
    const must = q.filter((x) => x.required), nice = q.filter((x) => !x.required);
    return `${profileSummary(profile) || 'Profile abhi khali hai. Dashboard > Jobs mein resume upload karo.'}\n\n${must.length ? `Zaroori baaki: ${must.map((x) => x.key).join(', ')}. Bharne ke liye: /jobs profile set <naam> <value> (ya dashboard mein).` : 'Search ke liye sab hai.'}${nice.length ? `\nAapply karne mein kaam aayega: ${nice.map((x) => x.key).join(', ')}` : ''}`;
  }
  if (word === 'auto') {
    const a = (args[0] ?? '').toLowerCase();
    if (a === 'run' || a === 'now') return (await runAutoNow(env)).message;
    if (a === 'result' || a === 'last') { const r = await getAutoResult(env); return r ? `${new Date(r.ts + 19_800_000).toISOString().slice(0, 16).replace('T', ' ')} IST\n${resultText(r, 40)}` : 'Abhi tak koi auto apply run nahi hua. /jobs auto run se chalao.'; }
    if (a === 'on' || a === 'off') await saveAutoApply(env, { enabled: a === 'on' });
    else if (a === 'limit' && args[1]) { const n = Number(args[1]); if (!Number.isInteger(n) || n < 1 || n > 50) return 'Limit 1 se 50 ke beech likho: /jobs auto limit 10'; await saveAutoApply(env, { limit: n }); }
    else if (/^\d{1,3}%?$/.test(a)) { const n = Number(a.replace('%', '')); if (n < 1 || n > 100) return 'Match 1 se 100 ke beech likho: /jobs auto 75'; await saveAutoApply(env, { min: n }); }
    else if (a) return 'Aise likho: /jobs auto on | off | 75 | limit 10';
    const last = await getAutoResult(env);
    return autoText(await getAutoApply(env), await autoAppliedToday(env)) + (last ? `\nPichhla run: ${last.applied} apply, ${last.manual} khud karne hain. Poora: /jobs auto result` : '');
  }
  if (word === 'alert') {
    const n = Number(args[0]);
    if (!Number.isInteger(n) || n < 1 || n > 100) return `Abhi ${await alertMin(env)}%. Badalne ke liye: /jobs alert 70`;
    await setSetting(env, 'jobs_alert_min', String(n));
    return `Theek hai, ab ${n}%+ ke naye jobs par hi message aayega.`;
  }
  if (word === 'new') {
    const l = await listJobs(env, { status: 'new', limit: 10 });
    return l.length ? `Naye jobs:\n${l.map((j) => jobLine(j)).join('\n')}\n\n"/jobs apply all" se sab queue karo.` : 'Abhi koi naya job nahi. Finder din mein 2 baar chalta hai.';
  }
  if (word === 'track') {
    const l = await listJobs(env, { status: 'active', limit: 30 });
    return l.length ? `${trackerText(await jobCounts(env))}\n\n${l.map((j) => jobLine(j, true)).join('\n')}` : 'Abhi koi application track nahi ho rahi. "/jobs apply all" se shuru karo.';
  }
  if (word === 'apply') {
    const min = Number((args.find((a) => /^\d{1,3}%?$/.test(a)) ?? '').replace('%', '')) || 60;
    const queue = await applyAll(env, { minMatch: min });
    if (!queue.length) return `${min}%+ ka koi naya job (apply link ke saath) nahi mila. Kam % se try karo: /jobs apply all 40`;
    const shown = queue.slice(0, MAX_LINKS);
    return `${queue.length} job queue mein hain. Pehle ${shown.length} ke links:\n\n${shown.map((j) => `${jobLine(j)}\n${j.apply_link}`).join('\n\n')}${queue.length > shown.length ? `\n\n...baaki ${queue.length - shown.length} dashboard ke Jobs tab mein (ek click se sab khul jaate hain).` : ''}\n\nSab apply ho jaye to: /jobs done all`;
  }
  if (word === 'done') {
    const queue = await listJobs(env, { status: 'queued', limit: 200 });
    const n = await setStatusMany(env, queue.map((j) => j.id), 'applied');
    return n ? `${n} job "applied" mark ho gaye. 7 din tak jawab na aaye to yaad dilaungi, aur company ka mail aaya to bata dungi.` : 'Queue khali hai.';
  }
  if (word === 'ignore' && /^\d+$/.test(args[0] ?? '')) {
    const j = await getJob(env, Number(args[0]));
    if (!j) return 'Is id ka job nahi mila.';
    await setStatus(env, j.id, 'ignored');
    return `#${j.id} chhod diya.`;
  }
  // plain "/jobs": tracker line + best new ones
  const top = await listJobs(env, { status: 'new', limit: 5 });
  const ready = !missingQuestions((await loadProfile(env)).profile).some((q) => q.required);
  return `${trackerText(await jobCounts(env))}${ready ? '' : '\n\nPehle resume upload karo (dashboard > Jobs > Profile), tab job finder aapke hisaab se dhoondhega.'}${top.length ? `\n\nTop naye:\n${top.map((j) => jobLine(j)).join('\n')}` : ''}\n\n/jobs help - saare commands`;
}
