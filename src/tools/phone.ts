import type { Tool } from './registry.ts';
import { ToolRefusal } from './errors.ts';
import { enqueue } from '../app/outbox.ts';
import { isWaAllowed } from '../app/wa.ts';

// Phone actions use only official intents/APIs on the phone. alarm, timer and torch are L3 (Boss's whitelist);
// everything that opens a person-to-person path (dial, SMS, WhatsApp) is L2 and Boss always presses send himself.
const num = (v: unknown) => String(v ?? '').replace(/[\s()-]/g, '');
const okNumber = (n: string) => /^\+?\d{5,15}$/.test(n);
const queued = 'Phone ko bhej diya. Phone online ho aur app khula ho to turant chalega.';

export const phoneTools: Tool[] = [
  {
    name: 'phone_alarm', level: 'L3', description: "Set an alarm on Boss's phone (24h hour, minute).",
    schema: { hour: { type: 'number', required: true }, minute: { type: 'number', required: true }, label: { type: 'string', maxLen: 40 } },
    run: async (env, a) => {
      const h = Number(a.hour), m = Number(a.minute);
      if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) throw new ToolRefusal('Alarm ka samay galat hai.');
      await enqueue(env, 'phone', { action: 'alarm', hour: h, minute: m, label: String(a.label ?? 'KIRA') });
      return `Alarm ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ke liye bhej diya. ${queued}`;
    },
  },
  {
    name: 'phone_timer', level: 'L3', description: "Start a countdown timer on Boss's phone (seconds, 1 to 86400).",
    schema: { seconds: { type: 'number', required: true }, label: { type: 'string', maxLen: 40 } },
    run: async (env, a) => {
      const s = Number(a.seconds);
      if (!Number.isInteger(s) || s < 1 || s > 86_400) throw new ToolRefusal('Timer 1 second se 24 ghante ke beech hona chahiye.');
      await enqueue(env, 'phone', { action: 'timer', seconds: s, label: String(a.label ?? 'KIRA') });
      return `${s} second ka timer bhej diya. ${queued}`;
    },
  },
  {
    name: 'phone_torch', level: 'L3', description: "Turn the phone torch 'on' or 'off'.",
    schema: { state: { type: 'string', required: true, maxLen: 3 } },
    run: async (env, a) => {
      const on = String(a.state).toLowerCase() === 'on';
      if (!on && String(a.state).toLowerCase() !== 'off') throw new ToolRefusal("Torch ke liye 'on' ya 'off' bolo.");
      await enqueue(env, 'phone', { action: 'torch', on });
      return `Torch ${on ? 'on' : 'off'} bhej diya. ${queued}`;
    },
  },
  {
    name: 'phone_open_app', level: 'L3', description: "Open an installed app on Boss's phone. \"name\" = the app name in English (WhatsApp, YouTube, Camera, Chrome, Maps, Gallery, Settings, Calculator ...).",
    schema: { name: { type: 'string', required: true, maxLen: 40 } },
    run: async (env, a) => { await enqueue(env, 'phone', { action: 'open_app', name: String(a.name) }); return `App kholne ka kaam bhej diya. ${queued}`; },
  },
  {
    name: 'phone_dial', level: 'L2', description: 'Open the phone dialer with a number filled in (Boss presses call himself).',
    schema: { number: { type: 'string', required: true, maxLen: 20 } },
    preview: async (_e, a) => { if (!okNumber(num(a.number))) throw new ToolRefusal('Number sahi nahi lag raha.'); return `Dialer kholna: ${num(a.number)} (call aap khud dabaoge)`; },
    run: async (env, a) => { await enqueue(env, 'phone', { action: 'dial', number: num(a.number) }); return `Dialer bhej diya. ${queued}`; },
  },
  {
    name: 'phone_sms', level: 'L2', description: 'Open the SMS app with number and text filled in (Boss presses send himself).',
    schema: { number: { type: 'string', required: true, maxLen: 20 }, text: { type: 'string', required: true, maxLen: 500 } },
    preview: async (_e, a) => { if (!okNumber(num(a.number))) throw new ToolRefusal('Number sahi nahi lag raha.'); return `SMS draft\nKisko: ${num(a.number)}\nText: ${a.text}\n(send aap khud dabaoge)`; },
    run: async (env, a) => { await enqueue(env, 'phone', { action: 'sms', number: num(a.number), text: String(a.text) }); return `SMS draft bhej diya. ${queued}`; },
  },
  {
    name: 'phone_wa_new', level: 'L2', description: 'Open a new WhatsApp chat with a prefilled text (Boss presses send himself).',
    schema: { number: { type: 'string', required: true, maxLen: 20 }, text: { type: 'string', required: true, maxLen: 500 } },
    preview: async (_e, a) => { if (!okNumber(num(a.number))) throw new ToolRefusal('Number sahi nahi lag raha.'); return `WhatsApp draft\nKisko: ${num(a.number)}\nText: ${a.text}\n(send aap khud dabaoge)`; },
    run: async (env, a) => { await enqueue(env, 'phone', { action: 'wa_new', number: num(a.number).replace('+', ''), text: String(a.text) }); return `WhatsApp draft bhej diya. ${queued}`; },
  },
  {
    name: 'wa_reply', level: 'L2',
    description: 'Reply to a WhatsApp message that is still in the notification shade, only for an allowed contact. Needs the notification key from the incoming message.',
    schema: { contact: { type: 'string', required: true, maxLen: 40 }, text: { type: 'string', required: true, maxLen: 500 }, key: { type: 'string', required: true, maxLen: 200 } },
    preview: async (env, a) => {
      if (!(await isWaAllowed(env, String(a.contact)))) throw new ToolRefusal(`${a.contact} allowed list mein nahi hai. Telegram: /wa allow ${a.contact}`);
      return `WhatsApp reply\nKisko: ${a.contact}\nText: ${a.text}`;
    },
    run: async (env, a) => {
      if (!(await isWaAllowed(env, String(a.contact)))) throw new ToolRefusal('Ye contact allowed list mein nahi hai.');
      await enqueue(env, 'phone', { action: 'wa_reply', contact: String(a.contact), text: String(a.text), key: String(a.key) });
      return 'Reply phone ko bhej diya. Agar notification ab nahi hai to phone batayega.';
    },
  },
];
