import type { Tool } from './registry.ts';
import { fmtWebAnswer, webAnswer } from '../ai/websearch.ts';
import { learnFromWeb } from '../memory/webfacts.ts';
import { fmtSync, syncHolidays } from '../friday/holidaysync.ts';

// v5.10 internet tools for EVERY specialist. Safe by design: the web text is read inside a tool-less summary call (src/ai/websearch.ts), so the agent
// that holds send/change tools only sees a short summary, never the raw page. (The raw tools news_search/read_url stay scout-only.)
export const webBrainTools: Tool[] = [
  {
    name: 'web_ask', level: 'L0',
    description: 'Search the internet and get a short sourced answer. Use when unsure or when it changes with time. Put the full question (with the year) in question. fresh=1 skips the 6-hour saved copy.',
    schema: { question: { type: 'string', required: true, maxLen: 200 }, fresh: { type: 'number' } },
    run: async (env, a) => fmtWebAnswer(await webAnswer(env, String(a.question), { fresh: Number(a.fresh) === 1 })),
  },
  {
    name: 'web_learn', level: 'L3',
    description: 'Search the internet AND save the answer in KIRA\'s memory with date and source (re-checked monthly). Durable public facts only, never private things.',
    schema: { topic: { type: 'string', required: true, maxLen: 60 }, question: { type: 'string', maxLen: 200 } },
    run: async (env, a) => {
      const r = await learnFromWeb(env, String(a.topic), a.question ? String(a.question) : undefined);
      return (r.saved ? 'Yaad kar liya (monthly dobara check hoga).\n' : 'Save nahi hua.\n') + r.text;
    },
  },
  {
    name: 'holiday_sync', level: 'L3',
    description: 'Fetch the NSE market-holiday list from the internet and save it (needs 2+ agreeing sites; a guess only with apply=1). Use when the holiday list is missing or Boss asks to update it.',
    schema: { apply: { type: 'number' }, force: { type: 'number' } },
    run: async (env, a) => fmtSync(await syncHolidays(env, { apply: Number(a.apply) === 1, force: Number(a.force) === 1 })),
  },
];
