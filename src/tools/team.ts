import type { Tool } from './registry.ts';
import { ToolRefusal } from './errors.ts';
import { enqueue } from '../app/outbox.ts';
import { flagOn } from '../app/openvoice.ts';
import { audit } from '../db.ts';
import { locationLine } from '../lib/location.ts';

// Slash commands the AI may run for Boss so he never has to type "/portfolio" (or any other command) himself.
// READ: show something. WRITE: change Boss's OWN organizer data (tasks, notes, spending, habits ...) in KIRA's own database, exactly what he
// would type; an unattended automation (readOnly) can never run these. Everything that touches money, rules, Google, devices, backups
// or Boss's own switches is NOT here: rules go through add_rule/delete_rule (approval), forget through forget_fact (approval), the rest only by Boss himself.
export const READ_COMMANDS = new Set([
  '/portfolio', '/today', '/scalp', '/watchlist', '/picks', '/alerts', '/global', '/quote', '/stockky',
  '/rules', '/reminders', '/holiday', '/friday', '/brief', '/status', '/health', '/ai', '/facts', '/automations', '/life', '/plan', '/tasks', '/habits', '/access', '/location',
  '/notes', '/spent', '/trend', '/goals', '/people', '/links', '/repeats', '/befores', '/habit_reminds', '/review', '/suggest', '/recall', '/fit', '/workout', '/meals',
  '/audit', '/devices', '/feedback', '/docs',
]);
export const WRITE_COMMANDS = new Set([
  '/task', '/done', '/task_del', '/habit', '/habit_remind', '/spend', '/spend_del', '/udhaar', '/journal', '/diary', '/note', '/note_del', '/note_edit', '/note_pin', '/note_unpin',
  '/idea', '/person', '/list', '/goal', '/goal_del', '/log', '/metric', '/mood', '/link', '/link_del', '/link_done', '/repeat', '/repeat_del', '/before', '/before_del', '/before_edit',
  '/budget', '/pref', '/card', '/grade', '/reveal', '/snooze', '/pomo', '/say', '/export_spend', '/reminder_del', '/quiet', '/water', '/weight', '/ate', '/fdone', '/ftask', '/fitnudge',
  '/galat',
]);
const REAL_MONEY = new Set(['/portfolio', '/today', '/scalp']);
/** What a scheduled automation may do with run_command: small organizer adds only, nothing that deletes, moves money or changes settings. */
const SAFE_FOR_AUTOMATION = new Set(['/task', '/habit', '/note', '/idea', '/journal', '/diary', '/log', '/metric', '/mood', '/link', '/water', '/say', '/pomo']);

/** Friend names Boss uses -> the specialist that does that work. */
export const TEAM_ALIASES: Record<string, string> = {
  friday: 'stock', jarvis: 'general', edith: 'scout', kira: 'general',
  mail: 'mail', stock: 'stock', tube: 'tube', youtube: 'tube', phone: 'phone', scout: 'scout', life: 'life', general: 'general',
};

export const teamTools: Tool[] = [
  {
    name: 'run_command', level: 'L0',
    description: 'Run any of Boss\'s slash commands for him, so he never types one: show (/portfolio /today /scalp /watchlist /picks /rules /reminders /plan /tasks /notes /spent /trend /friday /status ...) or do (/task /done /habit /spend /udhaar /journal /note /idea /list /goal /log /repeat /before /pomo /snooze /reminder_del /quiet ...). Put the command in "command", the rest of the line in "args". Rules, forget, money, Google, devices and switches are not here.',
    schema: { command: { type: 'string', required: true, maxLen: 30 }, args: { type: 'string', maxLen: 300 } },
    run: async (env, a, ctx) => {
      const cmd = '/' + String(a.command).trim().toLowerCase().replace(/^\//, '').replace(/@\w+$/, '');
      const write = WRITE_COMMANDS.has(cmd);
      if (!READ_COMMANDS.has(cmd) && !write) throw new ToolRefusal(`'${cmd}' main khud nahi chala sakti. Rule ke liye add_rule/delete_rule (approval), yaad mitane ke liye forget_fact (approval); baaki switch, Google, devices aur backup Boss khud chalate hain.`);
      if (write && ctx?.readOnly) throw new ToolRefusal('Ye dry-run hai, sirf padhne wale kaam chalte hain.');
      if (write && ctx?.unattended && !SAFE_FOR_AUTOMATION.has(cmd)) throw new ToolRefusal('Automation ye command nahi chala sakti.');
      if (REAL_MONEY.has(cmd) && !(await flagOn(env, 'portfolio_ai'))) return 'Portfolio ko AI ko dikhana band hai (/portfolio_ai on karo). Seedha bolo "mera portfolio dikhao", wo bina AI ke dikhega.';
      const { dashCommand } = await import('../app/cmd.ts');
      const r = await dashCommand(env, `${cmd} ${String(a.args ?? '').trim()}`.trim());
      if (write) await audit(env, 'run_command', 'L1', 'ok', cmd);
      return (r?.text ?? 'Kuch nahi mila.').slice(0, 2800);
    },
  },
  {
    name: 'team_ask', level: 'L0',
    description: 'Ask one of KIRA\'s specialist teammates and get their answer: friday (stocks, alerts), jarvis (general), edith (news/web research), mail, tube (YouTube), phone, life (organizer). Use when the question is clearly that teammate\'s job.',
    schema: { who: { type: 'string', required: true, maxLen: 12 }, question: { type: 'string', required: true, maxLen: 400 } },
    run: async (env, a, ctx) => {
      if (ctx?.team) throw new ToolRefusal('Teammate aage kisi aur teammate ko nahi puchh sakta.'); // no chains of teammates asking teammates
      const agent = TEAM_ALIASES[String(a.who).toLowerCase()];
      if (!agent) throw new ToolRefusal('Aisa koi teammate nahi. Options: friday, jarvis, edith, mail, tube, phone, life.');
      const { handleText } = await import('../brain/agent.ts');
      // The teammate inherits the caller's limits: an unattended automation (readOnly) can never reach write tools through a teammate.
      const r = await handleText(env, `team:${agent}`, String(a.question), { team: true, forceAgent: agent, locked: ctx?.locked, readOnly: ctx?.readOnly, unattended: ctx?.unattended });
      const pend = r.pending.length ? `\n(Approval bhi maangi gayi hai: ${r.pending.map((p) => p.preview).join(' | ').slice(0, 300)})` : '';
      return `${String(a.who).toUpperCase()} ka jawab: ${r.text}${pend}`;
    },
  },
  {
    name: 'my_location', level: 'L0',
    description: "Boss's current location (place name from his phone, with how old the fix is). Use for 'main kahan hoon', 'nearby', local weather or maps questions.",
    schema: { coords: { type: 'string', maxLen: 3 } },
    run: async (env, a) => (await locationLine(env, String(a.coords ?? '').toLowerCase() === 'yes')) ?? 'Phone ki location abhi nahi mili. Phone app kholo aur Location ki permission do.',
  },
  {
    name: 'phone_maps', level: 'L3',
    description: 'Open Google Maps on the phone: search a place ("query") or start navigation ("navigate" = yes). Empty query = show where Boss is.',
    schema: { query: { type: 'string', maxLen: 100 }, navigate: { type: 'string', maxLen: 3 } },
    run: async (env, a) => {
      await enqueue(env, 'phone', { action: 'maps', query: String(a.query ?? ''), navigate: String(a.navigate ?? '').toLowerCase() === 'yes' });
      return 'Maps kholne ke liye phone ko bhej diya. App khula ho to turant chalega, warna notification mein tap karo.';
    },
  },
];
