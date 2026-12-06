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
  description: 'Pomodoro-style focus schedule (25 min work, 5 min break, 15 min break after 4). minutes = total work time (10-600). start optional clock time ("14:30" or "2:30 PM", IST).',
  schema: { minutes: { type: 'number', required: true }, start: { type: 'string', maxLen: 10 } },
  run: async (_e, a) => {
    const start = a.start ? parseHHMM(String(a.start)) : null;
    if (a.start && start === null) return 'Start time aise do: 2:30 PM (ya 14:30).';
    return focusPlan(numArg(a.minutes, 0), start);
  },
};

/** v4: structured multi-step plan helper (no AI call) — forces clearer plans for complex asks. */
export const stepPlanTool: Tool = {
  name: 'skill_step_plan', level: 'L0',
  description: 'Break a goal into a clear ordered checklist. goal: what Boss wants. steps optional count (3-8). Returns a numbered plan Boss can follow or approve.',
  schema: { goal: { type: 'string', required: true, maxLen: 400 }, steps: { type: 'number' } },
  run: async (_e, a) => {
    const goal = String(a.goal || '').trim();
    if (!goal) return 'Goal khali hai.';
    const n = Math.max(3, Math.min(8, Number(a.steps) || 5));
    // Deterministic lightweight template — agent still fills details via tools when needed
    const lines = [
      `Goal: ${goal}`,
      `Plan (${n} steps):`,
      `1. Clarify success criteria and constraints.`,
      `2. Gather the key facts / data needed.`,
      `3. Compare options or draft the approach.`,
      `4. Execute the highest-leverage action first.`,
      `5. Review result and adjust.`,
    ].slice(0, n + 2);
    while (lines.length < n + 2) {
      lines.push(`${lines.length - 1}. Next concrete action toward the goal.`);
    }
    return lines.join('\n');
  },
};

export const planningTools: Tool[] = [decisionTool, focusTool, stepPlanTool];
