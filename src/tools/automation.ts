import type { Tool } from './registry.ts';
import { addAutomation, deleteAutomation, describeAuto, listAutomations, parseWhen } from '../friday/automations.ts';
import { ToolRefusal } from './errors.ts';

export const automationTools: Tool[] = [
  {
    name: 'automation_add', level: 'L2',
    description: 'Schedule a recurring READ-ONLY task (a report or check KIRA does by itself and messages to Boss). when must be exactly "daily 8:30am" or "weekly <english weekday> 9am" (24h "daily 08:30" also works) in IST, e.g. "weekly sunday 9am". task: what to look up, e.g. "YouTube channel ka haal aur naye comments ka mood".',
    schema: { when: { type: 'string', required: true, maxLen: 30 }, task: { type: 'string', required: true, maxLen: 300 } },
    preview: async (_e, a) => {
      const w = parseWhen(String(a.when));
      if (!w) throw new ToolRefusal('Samay samajh nahi aaya. "daily 8:30am" ya "weekly sunday 9am" chahiye.');
      return `Nayi automation\nKab: ${describeAuto(w)} (IST)\nKaam: ${a.task}\n\nYe apne-aap chalegi aur report bhejegi. Mail/SMS/WhatsApp jaisa kuch bhejna ho to wo aapse approval maangegi, khud kuch nahi bhejegi.`;
    },
    run: async (env, a) => `Automation lag gayi (#${(await addAutomation(env, String(a.when), String(a.task))).id}).`,
  },
  {
    name: 'automation_list', level: 'L0', description: 'List active automations with their ids.', schema: {},
    run: async (env) => {
      const l = await listAutomations(env);
      return l.length ? l.map((a) => `#${a.id} ${describeAuto(a)}: ${a.task}`).join('\n') : 'Koi automation nahi hai.';
    },
  },
  {
    name: 'automation_delete', level: 'L2', description: 'Remove an automation by id (from automation_list).',
    schema: { id: { type: 'number', required: true } },
    preview: async (_e, a) => `Automation #${a.id} hatana`,
    run: async (env, a) => ((await deleteAutomation(env, Number(a.id))) ? 'Hata di.' : 'Ye automation nahi mili.'),
  },
];
