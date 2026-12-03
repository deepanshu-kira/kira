import type { Tool } from '../tools/registry.ts';
import { decisionMatrix, focusPlan } from '../life/logic.ts';
import { numArg } from './util.ts';
import { parseHHMM } from '../friday/schedule.ts';

export const decisionTool: Tool = {
  name: 'skill_decision_matrix', level: 'L0',
  description: 'Compare options with weighted criteria. weights: "price=5, quality=3" (1-10). scores: "Phone A: price=4, quality=5; Phone B: price=5, quality=3" (0-10). Returns a ranked score out of 100.',
  schema: { weights: { type: 'string', required: true, maxLen: 300 }, scores: { type: 'string', required: true, maxLen: 900 } },
  run: async (_e, a) => decisionMatrix(String(a.weights), String(a.scores)),
};

export const focusTool: Tool = {
  name: 'skill_focus_plan', level: 'L0',
  description: 'Pomodoro-style focus schedule (25 min work, 5 min break, 15 min break after 4). minutes = total work time (10-600). start optional HH:MM (24h, IST).',
  schema: { minutes: { type: 'number', required: true }, start: { type: 'string', maxLen: 5 } },
  run: async (_e, a) => {
    const start = a.start ? parseHHMM(String(a.start)) : null;
    if (a.start && start === null) return 'Start time 24 ghante ke HH:MM mein do (jaise 14:30).';
    return focusPlan(numArg(a.minutes, 0), start);
  },
};

export const planningTools: Tool[] = [decisionTool, focusTool];
