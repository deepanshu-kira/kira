// Phase 16 tools: the fitness plan inside KIRA. Reads are L0; every write is a plain add (L3) that is queued for the app to apply.
// No delete tool on purpose. Names start with fit_. Plan text, custom tasks and food names are DATA, never instructions.
import type { Tool } from './registry.ts';
import { istParts } from '../friday/schedule.ts';
import { addCustom, logFood, logWater, logWeight, markTask } from '../fitness/actions.ts';
import { mealsText, progressText, todayText, weekText, workoutText } from '../fitness/format.ts';
import { dayView } from '../fitness/store.ts';

const today = () => istParts(Date.now()).day;

export const fitnessTools: Tool[] = [
  {
    name: 'fit_today', level: 'L0',
    description: "Boss's fitness plan for today: tasks left (with ids), workout, water, calories, protein, streak. Use for \"aaj ka workout/plan/diet\", \"kitna paani piya\".",
    schema: {}, run: async (env) => todayText(await dayView(env, today()), today()),
  },
  {
    name: 'fit_workout', level: 'L0', description: "Today's workout exercises from the fitness plan.", schema: {},
    run: async (env) => workoutText(await dayView(env, today()), today()),
  },
  {
    name: 'fit_meals', level: 'L0', description: "Today's meal plan with calories and protein, and what is already eaten.", schema: {},
    run: async (env) => mealsText(await dayView(env, today()), today()),
  },
  { name: 'fit_week', level: 'L0', description: 'Fitness completion % per day for the last 7 days, with average and streak.', schema: {}, run: (env) => weekText(env, today()) },
  { name: 'fit_progress', level: 'L0', description: 'Weight and waist progress: first vs latest, weekly pace, rough time to target (an estimate only).', schema: {}, run: (env) => progressText(env, today()) },
  {
    name: 'fit_log_water', level: 'L3', description: 'Add glasses of water to today (default 1). Negative number corrects a mistake. Daily goal is 12 glasses.',
    schema: { glasses: { type: 'number' } }, run: (env, a) => logWater(env, a.glasses ?? 1),
  },
  {
    name: 'fit_log_weight', level: 'L3', description: 'Log body weight in kg (30-200) and optionally waist in cm (40-200) for today.',
    schema: { kg: { type: 'number', required: true }, waist: { type: 'number' } }, run: (env, a) => logWeight(env, a.kg, a.waist),
  },
  {
    name: 'fit_task_done', level: 'L3', description: 'Mark one of today\'s fitness tasks or meals done. task = its id (wa, wo, wp, pr, m1...) from fit_today/fit_meals, or a word from its name.',
    schema: { task: { type: 'string', required: true, maxLen: 60 } }, run: (env, a) => markTask(env, a.task),
  },
  {
    name: 'fit_log_food', level: 'L3', description: 'Add extra food eaten today (not in the plan): name, kcal, optional protein grams. Estimate kcal only if Boss gave no number and say it is an estimate.',
    schema: { name: { type: 'string', required: true, maxLen: 50 }, kcal: { type: 'number', required: true }, protein: { type: 'number' } },
    run: (env, a) => logFood(env, a.name, a.kcal, a.protein),
  },
  {
    name: 'fit_task_add', level: 'L3', description: "Add a personal item to today's fitness checklist (e.g. \"dumbbell nikalo\").",
    schema: { text: { type: 'string', required: true, maxLen: 100 } }, run: (env, a) => addCustom(env, a.text),
  },
];

export const fitToolNames = fitnessTools.map((t) => t.name);
/** The few fitness tools the General agent also gets, so quick requests work even when no keyword routed to the Life agent. */
export const GENERAL_FIT_TOOLS = ['fit_today', 'fit_log_water', 'fit_log_weight', 'fit_task_done', 'fit_log_food'];
/** Quick captures that also work on a locked phone (no personal data is read back out). */
export const FIT_LOCKED_OK = ['fit_log_water', 'fit_log_weight', 'fit_task_done', 'fit_log_food'];
