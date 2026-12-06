import type { Tool } from './registry.ts';
import { ToolRefusal } from './errors.ts';
import { enqueue } from '../app/outbox.ts';
import { isWaAllowed, waAllow } from '../app/wa.ts';
import { fmt12 } from '../lib/time.ts';

// Phone actions use only official Android APIs on the phone. alarm, timer and torch are L3 (Boss's whitelist).
// Everything that reaches another person (call, SMS, WhatsApp) is L2: Boss sees the exact text in the chat and presses Approve, then the
// phone does it (SMS via SmsManager, call via ACTION_CALL, WhatsApp via the accessibility service). The older draft tools
// (phone_sms, phone_wa_new, phone_dial) stay for phones where those permissions are not given: they only open the app with the text filled in.
const num = (v: unknown) => String(v ?? '').replace(/[\s()-]/g, '');
const okNumber = (n: string) => /^\+?\d{5,15}$/.test(n);
/** Boss gives a number or a contact name. A name is resolved on the PHONE (Contacts), so the server never sees the address book. */
function who(a: Record<string, unknown>): { label: string; payload: Record<string, string> } {
  const n = num(a.number);
  if (n) { if (!okNumber(n)) throw new ToolRefusal('Number sahi nahi lag raha.'); return { label: n, payload: { number: n } }; }
  const name = String(a.name ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
  if (name.length < 2) throw new ToolRefusal('Number ya contact ka naam batao.');
  return { label: `${name} (phone ke Contacts se number dhoondhegi)`, payload: { name } };
}
const queued = 'Phone ko bhej diya. Phone online ho aur app khula ho to turant chalega.';

export const phoneTools: Tool[] = [
  {
    name: 'phone_alarm', level: 'L3', description: "Set an alarm on Boss's phone (24h hour, minute).",
    schema: { hour: { type: 'number', required: true }, minute: { type: 'number', required: true }, label: { type: 'string', maxLen: 40 } },
    run: async (env, a) => {
      const h = Number(a.hour), m = Number(a.minute);
      if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) throw new ToolRefusal('Alarm ka samay galat hai.');
      await enqueue(env, 'phone', { action: 'alarm', hour: h, minute: m, label: String(a.label ?? 'KIRA') });
      return `Alarm ${fmt12(h * 60 + m)} ke liye bhej diya. ${queued}`;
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
    name: 'phone_sms_send', level: 'L2',
    description: "SEND an SMS from Boss's phone (no extra tap). Give a phone number, or a contact name (the phone looks it up in Contacts). Boss sees the exact text in the chat and presses Approve first.",
    schema: { number: { type: 'string', maxLen: 20 }, name: { type: 'string', maxLen: 40 }, text: { type: 'string', required: true, maxLen: 500 } },
    preview: async (_e, a) => { const w = who(a); return `SMS bhejna\nKisko: ${w.label}\nText: ${a.text}\n(Approve dabate hi phone se seedha chala jayega)`; },
    run: async (env, a) => { const w = who(a); await enqueue(env, 'phone', { action: 'sms_send', ...w.payload, text: String(a.text) }); return `SMS bhejne ka kaam phone ko de diya (${w.label}). ${queued}`; },
  },
  {
    name: 'phone_call', level: 'L2',
    description: "Place a phone call from Boss's phone right away. Give a number or a contact name. Boss presses Approve in the chat first.",
    schema: { number: { type: 'string', maxLen: 20 }, name: { type: 'string', maxLen: 40 } },
    preview: async (_e, a) => { const w = who(a); return `Call lagana\nKisko: ${w.label}\n(Approve dabate hi call lag jayegi)`; },
    run: async (env, a) => { const w = who(a); await enqueue(env, 'phone', { action: 'call', ...w.payload }); return `Call lagane ka kaam phone ko de diya (${w.label}). ${queued}`; },
  },
  {
    name: 'phone_wa_send', level: 'L2',
    description: "SEND a WhatsApp message from Boss's phone (the app opens the chat and presses send itself). Give a number (with country code) or a contact name. Boss sees the exact text in the chat and presses Approve first.",
    schema: { number: { type: 'string', maxLen: 20 }, name: { type: 'string', maxLen: 40 }, text: { type: 'string', required: true, maxLen: 500 } },
    preview: async (_e, a) => { const w = who(a); return `WhatsApp message bhejna\nKisko: ${w.label}\nText: ${a.text}\n(Approve dabate hi phone se bhej diya jayega)`; },
    run: async (env, a) => { const w = who(a); await enqueue(env, 'phone', { action: 'wa_send', ...w.payload, ...(w.payload.number ? { number: w.payload.number.replace('+', '') } : {}), text: String(a.text) }); return `WhatsApp bhejne ka kaam phone ko de diya (${w.label}). ${queued}`; },
  },
  {
    name: 'wa_allow', level: 'L2',
    description: "Allow (on=yes) or stop (on=no) KIRA from reading and replying to WhatsApp messages from one contact name.",
    schema: { contact: { type: 'string', required: true, maxLen: 40 }, on: { type: 'string', maxLen: 3 } },
    preview: async (_e, a) => `WhatsApp list mein ${String(a.on ?? 'yes').toLowerCase() === 'no' ? 'se hatana' : 'jodna'}: ${a.contact}`,
    run: async (env, a) => {
      const on = String(a.on ?? 'yes').toLowerCase() !== 'no';
      const list = await waAllow(env, String(a.contact), on);
      return `${on ? 'Jod diya' : 'Hata diya'}: ${a.contact}. Allowed list: ${list.join(', ') || '(khali)'}`;
    },
  },
  {
    name: 'wa_reply', level: 'L2',
    description: 'Reply to a WhatsApp message that is still in the notification shade, only for an allowed contact. Needs the notification key from the incoming message.',
    schema: { contact: { type: 'string', required: true, maxLen: 40 }, text: { type: 'string', required: true, maxLen: 500 }, key: { type: 'string', required: true, maxLen: 200 } },
    preview: async (env, a) => {
      if (!(await isWaAllowed(env, String(a.contact)))) throw new ToolRefusal(`${a.contact} allowed list mein nahi hai. Pehle wa_allow se jodna hoga.`);
      return `WhatsApp reply\nKisko: ${a.contact}\nText: ${a.text}`;
    },
    run: async (env, a) => {
      if (!(await isWaAllowed(env, String(a.contact)))) throw new ToolRefusal('Ye contact allowed list mein nahi hai.');
      await enqueue(env, 'phone', { action: 'wa_reply', contact: String(a.contact), text: String(a.text), key: String(a.key) });
      return 'Reply phone ko bhej diya. Agar notification ab nahi hai to phone batayega.';
    },
  },
];
