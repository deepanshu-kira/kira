import type { Env } from './types.ts';
import { getSetting, setSetting, audit, getUsage, isStopped } from './db.ts';
import { handleText } from './brain/agent.ts';
import { approvePending, rejectPending, listPending, executeTool, type PendingInfo } from './tools/exec.ts';
import { listFacts } from './memory/memory.ts';
import { formatIST } from './lib/time.ts';
import { stockCommand } from './stockky/commands.ts';
import { fridayCommand } from './friday/commands.ts';
import { startConnect, finishConnect, disconnect, isConnected } from './google/client.ts';

type Markup = { inline_keyboard: { text: string; callback_data: string }[][] };

async function tg(env: Env, method: string, body: unknown): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) console.error('telegram error', method, res.status, (await res.text()).slice(0, 200));
}

export async function sendMessage(env: Env, chatId: string, text: string, markup?: Markup, opts: { silent?: boolean } = {}): Promise<void> {
  const chunks = text.match(/[\s\S]{1,3900}/g) ?? [''];
  for (let i = 0; i < chunks.length; i++) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: chunks[i], ...(opts.silent ? { disable_notification: true } : {}), ...(i === chunks.length - 1 && markup ? { reply_markup: markup } : {}) });
  }
}

async function sendPending(env: Env, chatId: string, p: PendingInfo): Promise<void> {
  await sendMessage(env, chatId, `Approval chahiye (10 min)\n\n${p.preview}`, {
    inline_keyboard: [[{ text: 'Approve', callback_data: `ap:${p.id}` }, { text: 'Reject', callback_data: `rj:${p.id}` }]],
  });
}

const HELP = `Main KIRA hoon. Phase 4 (FRIDAY) chalu hai.
Seedha likho ya bolo: baat, reminder ("kal 4 baje yaad dilana"), note ("ye yaad rakho ...").
/status - system haal
/facts - jo yaad hai
/forget <id> - yaad mitao (approval ke baad)
/pending - approvals
/audit - aakhri tool calls
/portfolio - Stockky (REAL agar router laga ho, "/portfolio demo" paper)
/quote RELIANCE, /watchlist, /picks, /stockky (health)
/friday - apne-aap kaam ka haal (subah 08:30, market 09:10 / 15:45, raat 21:30)
/brief morning|open|close|night - abhi brief maango
/rule fall 3 (watchlist ka koi stock 3% gire), /rule above RELIANCE 3000, /rules, /rule_del <id>
/quiet 23:00 07:00 | /quiet off - chup ghante
/reminders, /reminder_del <id>, /holiday, /brief_real on|off
/connect_google - Gmail/Calendar/YouTube (sirf padhna) jodo
/disconnect_google - Google hatao
KIRA STOP / KIRA START - sab automation band / chalu`;

export async function handleUpdate(env: Env, update: any): Promise<void> {
  const cb = update.callback_query;
  const msg = update.message;
  const chatId = String(cb?.message?.chat?.id ?? msg?.chat?.id ?? '');
  if (!chatId || chatId !== String(env.OWNER_CHAT_ID)) return; // strangers get silence

  const uid = Number(update.update_id ?? 0);
  const last = Number((await getSetting(env, 'last_update_id')) ?? 0);
  if (uid && uid <= last) return; // Telegram retry
  if (uid) await setSetting(env, 'last_update_id', String(uid));

  if (cb) {
    const [kind, id] = String(cb.data ?? '').split(':');
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id });
    if (kind === 'ap') await sendMessage(env, chatId, await approvePending(env, id));
    else if (kind === 'rj') await sendMessage(env, chatId, await rejectPending(env, id));
    return;
  }

  const text: string = (msg?.text ?? '').trim();
  if (!text) { await sendMessage(env, chatId, 'Abhi sirf text samajhti hoon Boss. Photo/voice aage ke phases mein.'); return; }

  const up = text.toUpperCase();
  if (up === 'KIRA STOP') {
    await setSetting(env, 'stop', '1'); await audit(env, 'kill_switch', 'L0', 'stop');
    await sendMessage(env, chatId, 'STOP. Saari automation band. Chalu karne ke liye "KIRA START".'); return;
  }
  if (up === 'KIRA START') {
    await setSetting(env, 'stop', '0'); await audit(env, 'kill_switch', 'L0', 'start');
    await sendMessage(env, chatId, 'Wapas online, Boss.'); return;
  }
  if (await isStopped(env)) { await sendMessage(env, chatId, 'STOP mode on hai. "KIRA START" bhejo.'); return; }

  if (text === '/start' || text === '/help') { await sendMessage(env, chatId, HELP); return; }

  if (text === '/connect_google') {
    try {
      const url = await startConnect(env);
      await sendMessage(env, chatId, `Ye link 10 minute chalega. Browser mein kholo, apna Google account chuno aur Allow karo (sirf padhne ki permission):\n\n${url}`);
    } catch (e) { await sendMessage(env, chatId, `Setup adhura hai: ${String(e).slice(0, 150)}`); }
    return;
  }
  if (text === '/disconnect_google') { await disconnect(env); await sendMessage(env, chatId, 'Google disconnect kar diya, tokens mita diye.'); return; }

  if (text === '/status') {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM facts) AS facts, (SELECT COUNT(*) FROM reminders WHERE done=0) AS rem').first<{ facts: number; rem: number }>();
    await sendMessage(env, chatId, `KIRA online\nGemini calls aaj: ${await getUsage(env, 'gemini')}/${env.AI_DAILY_CAP}\nGroq calls aaj: ${await getUsage(env, 'groq')}/${env.GROQ_DAILY_CAP}\nYaadein: ${c?.facts}\nPending reminders: ${c?.rem}\nGoogle: ${(await isConnected(env)) ? 'connected' : 'not connected'}\nTime: ${formatIST(new Date())}`);
    return;
  }
  if (text === '/facts') {
    const f = await listFacts(env, 20);
    await sendMessage(env, chatId, f.length ? f.map((x) => `#${x.id} [${x.category}] ${x.text}`).join('\n') : 'Abhi kuch yaad nahi.'); return;
  }
  if (text.startsWith('/forget')) {
    const r = await executeTool(env, 'forget_fact', { id: text.split(/\s+/)[1] }, 'owner');
    if (r.pending) await sendPending(env, chatId, r.pending); else await sendMessage(env, chatId, r.text);
    return;
  }
  if (text === '/pending') {
    const p = await listPending(env);
    if (!p.length) await sendMessage(env, chatId, 'Koi approval pending nahi.');
    for (const x of p) await sendPending(env, chatId, x);
    return;
  }
  if (text === '/audit') {
    const { results } = await env.DB.prepare('SELECT ts,tool,level,status FROM audit ORDER BY id DESC LIMIT 15').all<{ ts: number; tool: string; level: string; status: string }>();
    await sendMessage(env, chatId, results.length ? results.map((a) => `${formatIST(a.ts)} | ${a.tool} ${a.level} ${a.status}`).join('\n') : 'Audit khali hai.'); return;
  }

  const friday = await fridayCommand(env, text);
  if (friday !== null) { await sendMessage(env, chatId, friday); return; }

  const stock = await stockCommand(env, text);
  if (stock !== null) { await sendMessage(env, chatId, stock); return; }

  try {
    const reply = await handleText(env, chatId, text);
    await sendMessage(env, chatId, reply.text);
    for (const p of reply.pending) await sendPending(env, chatId, p);
  } catch (e) {
    console.error('handleText failed', String(e).slice(0, 300));
    await sendMessage(env, chatId, 'Boss, andar kuch gadbad ho gayi. `npx wrangler tail` mein error dikhega.');
  }
}

/** Called from the OAuth callback route. */
export async function notifyOwner(env: Env, text: string): Promise<void> {
  await sendMessage(env, String(env.OWNER_CHAT_ID), text);
}
export { finishConnect };
