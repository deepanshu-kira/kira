// Phase 13 Telegram commands for the personal organizer. Plain code, no AI call (free-tier friendly, instant, works even when the AI quota is over).
// The owner typed these himself, so deletes here need no approval (same as /rule_del). The AI-side deletes are L2 tools instead.
import type { Env } from '../types.ts';
import { ToolRefusal } from '../tools/errors.ts';
import { dayPlan } from './digest.ts';
import { suggestionText } from './insights.ts';
import { quickEntry } from './quick.ts';
import { sendDocument } from '../telegram.ts';
import { monthlyTrend, trendLine, listHabitNudges, setHabitNudge, expensesCsv, addDated, addNote, deleteDated, deleteNote, editDated, editNote, pinNote, listDated, notesText, pomoStatus } from './extras.ts';
import { parseAmount, parseTaskTokens } from './logic.ts';
import * as S from './store.ts';

export const LIFE_HELP = `Personal organizer (sab bina AI ke, turant):
/plan - aaj ka poora plan
/task Bijli bill due:kal p:1 #ghar - task jodo | /tasks [today|overdue|week|done] | /done 3 | /task_del 3
/habit add water | /habit water (aaj ho gaya) | /habits | /habit del water
/spend 250 food chai | /spent [today|week|month|2026-11] | /budget 20000 | /spend_del 5
/udhaar add Ram 500 note (+ = unhone lena, - = aapko dena) | /udhaar | /udhaar settle 2 | /udhaar del 2
/journal aaj ka din accha tha | /mood 4 thaka hua | /diary [shabd]
/person Ram | 12 May | dost | note | /people [naam] | /person del Ram
/list shopping add doodh, ande | /list shopping | /list shopping done doodh | /list shopping clear [all]
/link https://... [tag] | /links [tag] | /link_done 3 | /link_del 3
/goal add 100 km Dauda 100 km | /goal 3 +5 | /goals | /goal_del 3
/log water 2 L | /metric [water] [din]
/repeat daily 08:00 dawai | /repeat weekdays 09:00 standup | /repeat weekly monday 09:00 report | /repeat monthly 5 09:00 bill | /repeat monthly last 18:00 hisaab | /repeats | /repeat_del 2
/snooze [minute] [id] - aakhri reminder phir se
/card add sawal | jawab | /review | /reveal 3 | /grade 3 0-5
/before 2 2026-12-20 09:00 Bijli bill - 2 din pehle yaad dilao | /before 2,0 monthly 15 09:00 EMI | /before 1 yearly 25/12 10:00 Shaadi | /befores | /before_del 2 | /before_edit 2 text Naya naam | /before_edit 2 when 2,0 2026-12-20 09:00
/habit_remind water 08:00 - roz us samay poochho (ho chuka to nahi) | /habit_remind water off | /habit_reminds
/note Ram ka number #kaam | /idea video series #tube | /notes [#tag|idea|shabd] | /note_del 3 | /note_pin 3 | /note_unpin 3 | /note_edit 3 naya text #tag
/pomo 25 [x3] [naam] - focus timer (ping 0-5 min late ho sakti hai) | /pomo | /pomo stop
/say kharcha 200 chai - bolke likhne wala tareeka (task, habit, note, idea, diary bhi)
/trend - pichhle 6 mahine ka kharcha, pichhle mahine se tulna
/export_spend [month|all|2026-11] - kharcha ki CSV file (Excel/Sheets ke liye)
/suggest - is hafte kharche aur habits par smart salah (bina AI)
/pref home_city Lucknow | /pref bday_ping off | /recall <shabd> - purani baat-cheet mein dhoondho
/fit - fitness plan, workout, meals, paani, weight (/fit help)`;

const idOf = (s: string | undefined): number => {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) throw new ToolRefusal('Sahi number (id) likho.');
  return n;
};

/** Returns the reply text, or null when `text` is not one of these commands. */
export async function lifeCommand(env: Env, text: string, now = Date.now()): Promise<string | null> {
  const raw = text.trim();
  if (!raw.startsWith('/')) return null;
  const first = raw.split(/\s+/)[0];
  const cmd = first.toLowerCase().replace(/@\w+$/, '');
  const arg = raw.slice(first.length).trim();
  const words = arg ? arg.split(/\s+/) : [];
  try {
    switch (cmd) {
      case '/life': return LIFE_HELP;
      case '/plan': return await dayPlan(env, now);

      case '/task': { const t = parseTaskTokens(arg); return await S.addTask(env, t, now); }
      case '/tasks': return await S.listTasks(env, words[0] ?? 'open', now);
      case '/done': return await S.completeTask(env, idOf(words[0]), now);
      case '/task_del': return await S.deleteTask(env, idOf(words[0]));

      case '/habits': return await S.habitStatus(env, now);
      case '/habit': {
        if (!words.length) return await S.habitStatus(env, now);
        const sub = words[0].toLowerCase(), rest = words.slice(1).join(' ');
        if (sub === 'add') return await S.addHabit(env, rest, now);
        if (sub === 'del') return await S.deleteHabit(env, rest);
        return await S.logHabit(env, sub === 'done' ? rest : arg, undefined, now);
      }

      case '/spend': {
        const amt = parseAmount(words[0] ?? '');
        if (amt === null) return 'Aise likho: /spend 250 food chai';
        return await S.addExpense(env, { amount: amt, category: words[1], note: words.slice(2).join(' ') }, now);
      }
      case '/spent': return await S.expenseReport(env, words[0] ?? 'month', now);
      case '/spend_del': return await S.deleteExpense(env, idOf(words[0]));
      case '/budget': return words.length ? await S.setPref(env, 'monthly_budget', words[0]) : await S.expenseReport(env, 'month', now);

      case '/udhaar': {
        const sub = (words[0] ?? '').toLowerCase();
        if (!sub) return await S.listLedger(env);
        if (sub === 'settle') return await S.settleLedger(env, idOf(words[1]));
        if (sub === 'del') return await S.deleteLedger(env, idOf(words[1]));
        if (sub === 'add') {
          const amt = parseAmount(words[2] ?? '');
          if (!words[1] || amt === null) return 'Aise likho: /udhaar add Ram 500 kitaab (minus = aapko dena)';
          return await S.addLedger(env, { who: words[1], amount: amt, note: words.slice(3).join(' ') }, now);
        }
        return 'Options: /udhaar | /udhaar add Ram 500 note | /udhaar settle 2';
      }

      case '/journal': return await S.addJournal(env, arg, undefined, now);
      case '/mood': {
        const m = Number(words[0]);
        if (!Number.isInteger(m)) return 'Aise likho: /mood 4 thaka hua (1 bura, 5 bahut accha)';
        return await S.addJournal(env, words.slice(1).join(' ') || `Mood ${m}/5`, m, now);
      }
      case '/diary': return await S.journalRead(env, { query: arg || undefined }, now);

      case '/person': {
        if (words[0]?.toLowerCase() === 'del') return await S.deletePerson(env, words.slice(1).join(' '));
        const [name, birthday, relation, note] = arg.split('|').map((x) => x.trim());
        if (!name) return 'Aise likho: /person Ram | 12 May | dost | note';
        return await S.savePerson(env, { name, birthday, relation, note }, now);
      }
      case '/people': return await S.findPeople(env, arg || undefined, now);

      case '/list': {
        if (!words.length) return await S.listShow(env);
        const name = words[0], sub = (words[1] ?? '').toLowerCase(), rest = words.slice(2).join(' ');
        if (!sub) return await S.listShow(env, name);
        if (sub === 'add') return await S.listAdd(env, name, rest, now);
        if (sub === 'done') return await S.listDone(env, name, rest);
        if (sub === 'clear') return await S.listClear(env, name, rest.toLowerCase() === 'all' ? 'all' : 'done');
        return 'Options: /list shopping | /list shopping add doodh, ande | /list shopping done doodh | /list shopping clear [all]';
      }

      case '/link': {
        if (!words[0]) return 'Aise likho: /link https://example.com [tag]';
        return await S.addBookmark(env, { url: words[0], tag: words[1] }, now);
      }
      case '/links': return await S.listBookmarks(env, words[0]);
      case '/link_done': return await S.markBookmark(env, idOf(words[0]));
      case '/link_del': return await S.markBookmark(env, idOf(words[0]), true);

      case '/goals': return await S.listGoals(env, now);
      case '/goal_del': return await S.deleteGoal(env, idOf(words[0]));
      case '/goal': {
        if (words[0]?.toLowerCase() === 'add') {
          const target = parseAmount(words[1] ?? '');
          if (target === null || words.length < 4) return 'Aise likho: /goal add 100 km Dauda 100 km (target, unit, naam)';
          return await S.addGoal(env, { target, unit: words[2] === '-' ? '' : words[2], title: words.slice(3).join(' ') }, now);
        }
        const v = Number((words[1] ?? '').replace(/^\+/, ''));
        if (!words[0] || !Number.isFinite(v) || !words[1]) return 'Aise likho: /goal 3 +5 (goal id, kitna badha)';
        return await S.goalProgress(env, idOf(words[0]), v);
      }

      case '/log': {
        const v = Number(words[1]);
        if (!words[0] || !Number.isFinite(v) || !words[1]) return 'Aise likho: /log water 2 L';
        return await S.logMetric(env, { name: words[0], value: v, unit: words[2] }, now);
      }
      case '/metric': return await S.metricSummary(env, words[0], words[1] ?? 7, now);

      case '/repeat': {
        const kind = (words[0] ?? '').toLowerCase();
        const n = kind === 'daily' || kind === 'weekdays' || kind === 'weekends' ? 2 : kind === 'monthly' && (words[1] ?? '').toLowerCase() === 'last' ? 3 : 3;
        if (!['daily', 'weekdays', 'weekends', 'weekly', 'monthly'].includes(kind) || words.length <= n) return 'Aise likho: /repeat daily 08:00 dawai | /repeat weekdays 09:00 standup | /repeat weekly monday 09:00 report | /repeat monthly 5 09:00 bill | /repeat monthly last 18:00 hisaab';
        return await S.addRecurring(env, words.slice(n).join(' '), words.slice(0, n).join(' '), now);
      }
      case '/repeats': return await S.listRecurring(env);
      case '/repeat_del': return await S.deleteRecurring(env, idOf(words[0]));
      case '/before': {
        const offs = words[0] ?? '';
        const w1 = (words[1] ?? '').toLowerCase();
        const n = w1 === 'monthly' || w1 === 'yearly' ? 3 : 2;
        if (words.length <= n + 1) return 'Aise likho: /before 2 2026-12-20 09:00 Bijli bill | /before 2,0 monthly 15 09:00 EMI | /before 1 yearly 25/12 10:00 Shaadi';
        return await addDated(env, words.slice(n + 1).join(' '), words.slice(0, n + 1).join(' '), now);
      }
      case '/befores': return await listDated(env);
      case '/before_del': return await deleteDated(env, idOf(words[0]));
      case '/before_edit': {
        // /before_edit 3 text Naya naam   |   /before_edit 3 when 2,0 2026-12-20 09:00 (monthly 15 09:00, yearly 25/12 10:00)
        const what = (words[1] ?? '').toLowerCase();
        if (what === 'text' && words.length > 2) return await editDated(env, idOf(words[0]), { text: words.slice(2).join(' ') }, now);
        if (what === 'when' && words.length > 2) return await editDated(env, idOf(words[0]), { spec: words.slice(2).join(' ') }, now);
        return 'Aise likho: /before_edit 3 text Naya naam | /before_edit 3 when 2,0 2026-12-20 09:00 | /before_edit 3 when 1 monthly 15 09:00';
      }

      case '/note': case '/idea': {
        if (!arg) return `Aise likho: ${cmd} Ram ka number #kaam`;
        return await addNote(env, { text: arg, kind: cmd === '/idea' ? 'idea' : 'note' }, now);
      }
      case '/notes': {
        const tag = words.find((w) => w.startsWith('#'));
        const kind = words.find((w) => ['note', 'idea'].includes(w.toLowerCase()));
        const query = words.filter((w) => w !== tag && w !== kind).join(' ');
        return await notesText(env, { query: query || undefined, tag, kind });
      }
      case '/note_del': return await deleteNote(env, idOf(words[0]));
      case '/note_pin': return await pinNote(env, idOf(words[0]), true);
      case '/note_unpin': return await pinNote(env, idOf(words[0]), false);
      case '/note_edit': {
        if (words.length < 2) return 'Aise likho: /note_edit 3 naya text #tag (tag naye text ke #tag se badal jaate hain)';
        return await editNote(env, idOf(words[0]), { text: words.slice(1).join(' ') });
      }

      case '/pomo': return arg ? await quickEntry(env, `pomodoro ${arg}`, {}, now) : await pomoStatus(env, now);
      case '/say': return arg ? await quickEntry(env, arg, {}, now) : 'Aise likho: /say kharcha 200 chai';
      case '/habit_remind': {
        if (words.length < 2) return 'Aise likho: /habit_remind water 08:00 (band karne ke liye: /habit_remind water off)';
        return await setHabitNudge(env, words.slice(0, -1).join(' '), words[words.length - 1], now);
      }
      case '/habit_reminds': return await listHabitNudges(env);
      case '/trend': {
        const t = await monthlyTrend(env, now);
        if (!t.some((m) => m.amount > 0)) return 'Abhi kharche ka data nahi hai.';
        return `📊 Pichhle 6 mahine:\n${t.map((m) => `${m.month}: Rs ${m.amount.toLocaleString('en-IN')}`).join('\n')}${trendLine(t) ? `\n${trendLine(t)}` : ''}`;
      }
      case '/export_spend': {
        const x = await expensesCsv(env, words[0] ?? 'month', now);
        await sendDocument(env, String(env.OWNER_CHAT_ID), x.name, x.csv, `Kharcha: ${x.rows} entry, kul Rs ${x.total}.`);
        return `CSV bhej di (${x.rows} entry).`;
      }
      case '/suggest': return await suggestionText(env, now);
      case '/snooze': return await S.snoozeReminder(env, words[0], words[1], now);

      case '/card': {
        if (words[0]?.toLowerCase() !== 'add') return 'Aise likho: /card add sawal | jawab';
        const [q, a] = words.slice(1).join(' ').split('|').map((x) => x.trim());
        return await S.addCard(env, q, a, now);
      }
      case '/review': return await S.nextCard(env, now, false);
      case '/reveal': return await S.revealCard(env, idOf(words[0]));
      case '/grade': return await S.gradeCard(env, idOf(words[0]), Number(words[1]), now);

      case '/pref': return words.length >= 2 ? await S.setPref(env, words[0], words.slice(1).join(' ')) : await S.getPrefs(env);
      case '/recall': return await S.historySearch(env, arg);
      default: return null;
    }
  } catch (e) {
    if (e instanceof ToolRefusal) return e.message;
    throw e;
  }
}
