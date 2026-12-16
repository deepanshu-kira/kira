// Dashboard command runner: every command that used to need Telegram runs here, so the dashboard is the main control room
// and Telegram is only a backup channel. Same plain-code handlers as Telegram, no AI call.
import type { Env } from '../types.ts';
import { stockCommand } from '../stockky/commands.ts';
import { fridayCommand } from '../friday/commands.ts';
import { lifeCommand } from '../life/commands.ts';
import { fitCommand } from '../fitness/commands.ts';
import { listFacts } from '../memory/memory.ts';
import { executeTool, type PendingInfo } from '../tools/exec.ts';
import { healthReport } from './health.ts';
import { listDevices, revokeDevice } from './devices.ts';
import { waAllow, waList } from './wa.ts';
import { sendBackup } from './backup.ts';
import { describeAuto, listAutomations } from '../friday/automations.ts';
import { startConnect, disconnect, isConnected, writeEnabled } from '../google/client.ts';
import { formatIST } from '../lib/time.ts';
import { aiStatus } from '../ai/provider.ts';
import { flagCommand } from './openvoice.ts';
import { autopilotCommand } from './autopilot.ts';
import { locationLine } from '../lib/location.ts';
import { feedbackSummary, galatCommand } from './feedback.ts';
import { docsCommand } from '../memory/doccmd.ts';
import { jobsCommand } from '../jobs/commands.ts';
import { shortsCommand } from '../shorts/commands.ts';

export interface CmdResult { text: string; pending?: PendingInfo[] }

export const DASH_HELP = `Dashboard se sab kuch:
STOCKKY: /stockky /portfolio /portfolio demo /today /scalp /watchlist /picks /alerts /global /quote RELIANCE
FRIDAY: /friday /brief morning|open|close|night|weekly /brief_real on|off /rule fall 3 /rules /rule_del 3 /quiet 23:00 07:00 /holiday /reminders /reminder_del 3
LIFE: /life (poori list) /plan /task /tasks /habit /spend /udhaar /journal /note ...
FITNESS: /fit (aaj ka plan) /fit week /fit progress /workout /meals /water 2 /weight 73.5 96 /ate 300 paneer p20 /fdone wa /ftask ... /fitnudge 19:30 (poora app: /fitness/)
VOICE: /access /voice_open on|off /portfolio_ai on|off /autopilot on|off /location
DOCUMENTS: /docs (list) /docs find <shabd> /docs ask <sawaal> /docs add <naam> | <text> /docs del <id>
JOBS: /jobs /jobs new /jobs apply all /jobs done all /jobs track /job <id> interview (poori list: /jobs help)
SHORTS: /short /short plan /short now /short test (poori list: /short help)
SYSTEM: /galat [kya galat tha] (aakhri jawab galat) /feedback /status /health /ai /facts /forget 3 /audit /automations /devices /revoke <id> /wa list /backup /connect_google /disconnect_google
Sab kuch app mein hota hai (Settings mein Google, WhatsApp, Autopilot, naya device). Telegram ab sirf optional backup channel hai.`;

/** Returns a reply, or null if `text` is not a command (then it goes to the AI chat). */
export async function dashCommand(env: Env, raw: string): Promise<CmdResult | null> {
  const text = raw.trim();
  if (!text.startsWith('/')) return null;
  const [first, ...rest] = text.split(/\s+/);
  const cmd = first.toLowerCase().replace(/@\w+$/, '');

  if (cmd === '/help' || cmd === '/start') return { text: DASH_HELP };
  if (cmd === '/galat') return { text: await galatCommand(env, rest.join(' '), 'cmd') };
  if (cmd === '/feedback') return { text: await feedbackSummary(env) };
  if (cmd === '/docs' || cmd === '/doc') return { text: (await docsCommand(env, text)) ?? DASH_HELP };
  if (cmd === '/location') return { text: (await locationLine(env, true)) ?? 'Location abhi nahi mili. Phone app kholo ya dashboard mein location button dabao.' };
  { const j = await jobsCommand(env, text); if (j !== null) return { text: j }; }
  { const sh = await shortsCommand(env, text); if (sh !== null) return { text: sh }; }
  { const f = await flagCommand(env, text); if (f !== null) return { text: f }; }
  { const f = await autopilotCommand(env, text); if (f !== null) return { text: f }; }

  if (cmd === '/status') {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM facts) AS facts, (SELECT COUNT(*) FROM reminders WHERE done=0) AS rem').first<{ facts: number; rem: number }>();
    const ai = (await aiStatus(env)).map((a) => `${a.label}: ${a.used}/${a.cap} (${a.status})`).join('\n');
    return { text: `KIRA online\n${ai}\nYaadein: ${c?.facts}\nPending reminders: ${c?.rem}\nGoogle: ${(await isConnected(env)) ? ((await writeEnabled(env)) ? 'connected (likhne ki permission ke saath)' : 'connected (sirf padhna)') : 'not connected'}\nPhone/browser devices: ${(await listDevices(env)).filter((d) => !d.revoked).length}\nTime: ${formatIST(new Date())}` };
  }
  if (cmd === '/ai') {
    return { text: (await aiStatus(env)).map((a) => `${a.position}. ${a.label} - ${a.status}${a.configured ? '' : ' (key nahi)'} | aaj ${a.used}/${a.cap} | ${a.model}${a.lastErr ? `\n   aakhri error: ${a.lastErr}` : ''}`).join('\n') + '\n\nOrder/on-off badalne ke liye AI tab kholo.' };
  }
  if (cmd === '/health') {
    const h = await healthReport(env);
    return { text: [...h.lines, '', ...(h.problems.length ? h.problems.map((p) => `⚠ ${p}`) : ['Sab theek lag raha hai.'])].join('\n') };
  }
  if (cmd === '/facts') {
    const f = await listFacts(env, 20);
    return { text: f.length ? f.map((x) => `#${x.id} [${x.category}] ${x.text}`).join('\n') : 'Abhi kuch yaad nahi.' };
  }
  if (cmd === '/forget') {
    const r = await executeTool(env, 'forget_fact', { id: rest[0] }, 'owner');
    return { text: r.pending ? 'Approval chahiye, neeche Approve dabao.' : r.text, pending: r.pending ? [r.pending] : undefined };
  }
  if (cmd === '/audit') {
    const { results } = await env.DB.prepare('SELECT ts,tool,level,status FROM audit ORDER BY id DESC LIMIT 15').all<{ ts: number; tool: string; level: string; status: string }>();
    return { text: results.length ? results.map((a) => `${formatIST(a.ts)} | ${a.tool} ${a.level} ${a.status}`).join('\n') : 'Audit khali hai.' };
  }
  if (cmd === '/automations') {
    const l = await listAutomations(env);
    return { text: l.length ? l.map((a) => `#${a.id} ${describeAuto(a)}: ${a.task}`).join('\n') + '\n\nNayi banane ke liye Chat mein bolo: "har Sunday 9 baje channel report bhejna".' : 'Koi automation nahi. Chat mein bolo: "har Sunday 9 baje channel ka haal bhejna".' };
  }
  if (cmd === '/devices') {
    const d = await listDevices(env);
    return { text: d.length ? d.map((x) => `${x.id} | ${x.name} | ${formatIST(x.created_at)}${x.revoked ? ' | HATAYA GAYA' : ''}`).join('\n') + '\n\nHatane ke liye: /revoke <id> ya Devices tab.' : 'Koi device juda nahi.' };
  }
  if (cmd === '/revoke') {
    return { text: (await revokeDevice(env, rest[0] ?? '')) ? 'Device hata diya.' : 'Is id ka koi active device nahi mila. /devices dekho.' };
  }
  if (cmd === '/wa') {
    const [sub, ...name] = rest;
    if (sub === 'allow' || sub === 'deny') { const l = await waAllow(env, name.join(' '), sub === 'allow'); return { text: `WhatsApp allowed: ${l.join(', ') || '(koi nahi)'}` }; }
    const l = await waList(env);
    return { text: `WhatsApp allowed: ${l.join(', ') || '(koi nahi)'}\nJodne ke liye: /wa allow <contact ka naam>` };
  }
  if (cmd === '/backup') {
    await sendBackup(env, 'manual');
    return { text: 'Backup bhej diya (agar Telegram backup channel juda hai). Seedha download ke liye Settings / Backup dekho.' };
  }
  if (cmd === '/connect_google') {
    try {
      const write = rest[0] === 'write';
      const url = await startConnect(env, write);
      return { text: `Ye link 10 minute chalega. Browser mein kholo aur Allow karo (${write ? 'padhne + likhne ki permission, har kaam par approval' : 'sirf padhna'}):\n${url}` };
    } catch (e) { return { text: `Setup adhura hai: ${String(e).slice(0, 150)}` }; }
  }
  if (cmd === '/disconnect_google') { await disconnect(env); return { text: 'Google disconnect kar diya, tokens mita diye.' }; }
  if (cmd === '/pair') return { text: 'Ye device pehle se juda hai. Naya device jodne ke liye app Settings mein "Naya device jodo" dabao, wahan code dikhega.' };

  for (const fn of [fridayCommand, lifeCommand, fitCommand, stockCommand]) {
    const r = await fn(env, text);
    if (r !== null) return { text: r };
  }
  return { text: 'Ye command nahi pehchani. /help dekho.' };
}
