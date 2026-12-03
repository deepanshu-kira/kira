// Phase 15: "bolke likhwana". One sentence (typed or from the mic) -> one entry, using plain patterns in logic.ts. No AI call.
// Used by the dashboard mic box and the Telegram /say command. Live voice calls the same store functions through its own tool declarations.
import type { Env } from '../types.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { parseQuickEntry, QUICK_HELP } from './logic.ts';
import { addExpense, addJournal, addTask, logHabit } from './store.ts';
import { addNote, pomoStart, pomoStop } from './extras.ts';

export const LOCKED_QUICK = 'Phone lock hai. Abhi sirf kharcha, task, habit, note/idea aur diary likh sakti hoon. Pomodoro ke liye unlock karo.';
const LOCK_OK = new Set(['expense', 'task', 'habit', 'note', 'idea', 'journal']);

export async function quickEntry(env: Env, text: string, opts: { locked?: boolean } = {}, now = Date.now()): Promise<string> {
  const q = parseQuickEntry(text);
  if (!q) throw new ToolRefusal(`Ye samajh nahi aaya. ${QUICK_HELP}`);
  if (opts.locked && !LOCK_OK.has(q.kind)) throw new ToolRefusal(LOCKED_QUICK);
  switch (q.kind) {
    case 'expense': return addExpense(env, { amount: q.amount, category: q.category, note: q.note }, now);
    case 'task': return addTask(env, { title: q.title, due: q.due, prio: q.prio, tag: q.tag }, now);
    case 'habit': return logHabit(env, q.name, undefined, now);
    case 'note': case 'idea': return addNote(env, { text: q.text, kind: q.kind }, now);
    case 'journal': return addJournal(env, q.text, q.mood, now);
    case 'pomo': return pomoStart(env, { minutes: q.minutes, rounds: q.rounds, label: q.label }, now);
    case 'pomo_stop': return pomoStop(env);
  }
}
