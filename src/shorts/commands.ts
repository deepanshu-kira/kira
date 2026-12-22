import type { Env } from '../types.ts';
import { setSetting } from '../db.ts';
import { istDateKey, formatISTShort } from '../lib/time.ts';
import { triggerShort, dispatchConfigured } from './dispatch.ts';
import { dayOf, DAYS, isDay, THEMES } from './plan.ts';
import { getQueue, listShorts, streak, todaysShort } from './store.ts';
import { reviewShort } from './review.ts';
import { addIdea, dropIdea, getIdea, listIdeas, MAX_IDEA_CHARS } from './ideas.ts';

// v5.16 Shorts commands (Telegram + dashboard command box). Plain code. Null when the text is not a /short command.
export const SHORTS_HELP = `Roz ka YouTube Short (GitHub par banta hai, roz 2 Shorts, 1 PM aur 7 PM IST):
/short - aaj ka haal + pichhle Shorts
/short idea <apna idea> - idea queue mein daalo (roz ka Short pehle queue ka idea lega, phir theme se)
/short ideas - queue ke ideas   |   /short drop <id> - idea hatao
/short plan - hafte ke theme (har din alag)
/short now - abhi NAYA Short banao (idea queue ka agla idea, nahi to aaj ka theme). Aage ke liye bane Short ko haath nahi lagata
/short now <idea> - apne idea par abhi naya Short banao (ek line ya poora paragraph)
/short prep - aage ke liye ek Short banao (queue mein rakhta hai, upload apne samay par)
/short queue - aage ke liye bane Shorts (kal ke liye wagairah)
/short post - queue ka Short abhi upload karo
/short now force <idea> - aaj ka Short ban chuka ho tab bhi doosra banao
/short make <id> - queue ke idea number par abhi banao
/short test - dry run: poora banega, YouTube par upload nahi hoga
/short trend - EXTRA Short abhi, live trending topic par (kabhi bhi, kitne bhi; roz ke Short mein nahi ginta)
/short trend test - trending dry run (upload nahi)
/short day thu - aaj Thursday ka theme chalao
/short watch on|off - raat 11:30 tak Short na bane to batane wala alert`;

export function planText(): string {
  return DAYS.map((d) => `${d.toUpperCase()}: ${THEMES[d]}`).join('\n') + '\n\nBadalne ke liye shorts/config/weekly_plan.json edit karo.';
}

/** A manual Short counts as today's Short. If today's is already made, ask before making a second one. */
async function guardSecond(env: Env, flags: string[], run: (force: boolean) => Promise<string>): Promise<string> {
  const forced = (flags[0] ?? '').toLowerCase() === 'force';
  if (!forced && (await todaysShort(env))) return 'Aaj ka Short ban chuka hai. Doosra bhi chahiye to "force" likho: /short now force <idea>  ya  /short make <id> force';
  return run(forced || !!(await todaysShort(env)));
}

export async function shortsCommand(env: Env, raw: string): Promise<string | null> {
  const m = /^\/shorts?(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(raw.trim());
  if (!m) return null;
  const rest = (m[1] ?? '').trim();
  const [sub = '', ...args] = rest.split(/\s+/);
  const word = sub.toLowerCase();

  if (word === 'help') return SHORTS_HELP;
  if (word === 'plan') return planText();
  if (word === 'watch') {
    const on = (args[0] ?? '').toLowerCase() !== 'off';
    await setSetting(env, 'shorts_watch', on ? 'on' : 'off');
    return on ? 'Theek hai: raat 11:30 tak Short na bana to bata dungi.' : 'Short alert band.';
  }
  if (word === 'queue') {
    const q = await getQueue(env);
    return q.length ? `Aage ke liye taiyaar Shorts (upload apne samay par: 1 PM aur 7 PM):\n${q.map((x) => `${x.day} | ${x.title} | ${Math.round(x.seconds)}s`).join('\n')}` : 'Aage ke liye koi Short taiyaar nahi. /short prep se banao; yeh GitHub par apne-aap bhi banta hai (subah 2 aur dopahar 2 baje).';
  }
  if (word === 'prep' || word === 'prepare') return (await triggerShort(env, { prepare: true })).message;
  if (word === 'post') {
    if (!(await getQueue(env)).length) return 'Queue khali hai. Pehle /short prep se banao.';
    return guardSecond(env, args, async (force) => (await triggerShort(env, { post_queued: true, force })).message);
  }
  if (word === 'review') {
    const w = (await listShorts(env, 20)).filter((x) => x.privacy === 'private' && !x.dry_run && x.video_id);
    return w.length ? w.map((x) => `#${x.id} ${x.title}\nhttps://youtu.be/${x.video_id}`).join('\n') + '\n\n/short ok <number> | /short no <number> | /short redo <number>' : 'Review ke liye kuch nahi hai.';
  }
  if (word === 'ok' || word === 'no' || word === 'redo') return reviewShort(env, word, Number(args[0]));
  if (word === 'idea') {
    const r = await addIdea(env, rest.slice(sub.length).trim());
    if (!r.ok) return `${r.error} Aise likho: /short idea <apna idea, ek line ya paragraph> (max ${MAX_IDEA_CHARS} akshar)`;
    const n = (await listIdeas(env, 'queued')).length;
    return `${r.duplicate ? 'Yeh idea pehle se queue mein hai' : 'Idea queue mein'} (#${r.idea.id}). Queue mein ab ${n}. Roz ka Short pehle queue ka idea lega.`;
  }
  if (word === 'ideas') {
    const l = await listIdeas(env, 'queued');
    return l.length ? `Queue ke ideas (upar wala pehle banega):\n${l.map((i) => `#${i.id} ${i.text.replace(/\s+/g, ' ').slice(0, 110)}`).join('\n')}\n\nAbhi banane ke liye: /short make <id>   |   hatane ke liye: /short drop <id>` : 'Queue khali hai. /short idea <idea> se daalo; tab tak Short theme se banega.';
  }
  if (word === 'drop') {
    const id = Number(args[0]);
    return Number.isInteger(id) && (await dropIdea(env, id)) ? `Idea #${id} hata diya.` : 'Is number ka koi idea queue mein nahi.';
  }
  if (word === 'make') {
    const id = Number(args[0]), idea = Number.isInteger(id) ? await getIdea(env, id) : null;
    if (!idea || idea.status !== 'queued') return 'Is number ka idea queue mein nahi. /short ideas se dekho.';
    return guardSecond(env, args.slice(1), async (force) => (await triggerShort(env, { idea: idea.text, idea_id: idea.id, force })).message);
  }
  if (word === 'trend' || word === 'trending') {
    return (await triggerShort(env, { trending: true, dry_run: (args[0] ?? '').toLowerCase() === 'test' })).message;
  }
  if (word === 'now' || word === 'test' || word === 'day') {
    if (word === 'day') {
      const d = (args[0] ?? '').toLowerCase().slice(0, 3);
      if (!isDay(d)) return `Aise likho: /short day thu (${DAYS.join(', ')})`;
      return (await triggerShort(env, { day: d })).message;
    }
    if (word === 'test') return (await triggerShort(env, { idea: args.join(' '), dry_run: true })).message;
    const forced = (args[0] ?? '').toLowerCase() === 'force';
    const idea = (forced ? args.slice(1) : args).join(' ');
    return guardSecond(env, forced ? ['force'] : [], async (force) => (await triggerShort(env, { idea, force })).message);
  }
  // plain "/short": status
  const now = Date.now(), today = istDateKey(new Date(now));
  const [done, recent] = await Promise.all([todaysShort(env, now), listShorts(env, 7)]);
  const days = (await listShorts(env, 60)).filter((s) => !s.dry_run).map((s) => s.ist_day);
  const head = done
    ? `Aaj ka Short ban gaya (${done.theme || THEMES[dayOf(today)]}): ${done.title}${done.video_id ? `\nhttps://youtu.be/${done.video_id}` : ''}${done.privacy && done.privacy !== 'public' ? `\nPrivacy: ${done.privacy} (YouTube Studio se public karo)` : ''}`
    : `Aaj ka Short abhi nahi bana. Theme: ${THEMES[dayOf(today)]}. Roz 1 PM aur 7 PM par apne-aap aata hai${dispatchConfigured(env) ? '; abhi chahiye to /short now.' : '.'}`;
  const s = streak([...new Set(days)], today);
  const queued = await getQueue(env);
  const waiting = queued.length ? `\nAage ke liye taiyaar: ${queued.length} (${queued.map((x) => x.day.slice(5)).join(', ')}). /short queue` : '';
  const list = recent.length ? `\n\nPichhle Shorts:\n${recent.map((r) => `${formatISTShort(r.ts)} | ${r.title}${r.dry_run ? ' (dry run)' : ''}`).join('\n')}` : '';
  return `${head}${s ? `\nLagataar: ${s} din` : ''}${waiting}${list}`;
}
