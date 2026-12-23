import { noticeAction } from './instagram/notice.ts';
import { reviewShort } from './shorts/review.ts';
import { jobsCommand, JOBS_DONE_MARKUP } from './jobs/commands.ts';
import { shortsCommand } from './shorts/commands.ts';
import type { Env } from './types.ts';
import { getSetting, setSetting, audit, getUsage, isStopped } from './db.ts';
import { handleText } from './brain/agent.ts';
import { approvePending, rejectPending, listPending, executeTool, type PendingInfo } from './tools/exec.ts';
import { listFacts } from './memory/memory.ts';
import { formatIST } from './lib/time.ts';
import { stockCommand } from './stockky/commands.ts';
import { fridayCommand } from './friday/commands.ts';
import { lifeCommand } from './life/commands.ts';
import { fitCommand } from './fitness/commands.ts';
import { startConnect, finishConnect, disconnect, isConnected, writeEnabled } from './google/client.ts';
import { startConnect as igStart, igOauthReady, igStatus } from './instagram/client.ts';
import { igDailyCommand } from './instagram/dailycmd.ts';
import { luckyAction } from './instagram/luckydraw.ts';
import { luckyCommand } from './instagram/luckycmd.ts';
import { ingestTelegram } from './instagram/pool.ts';
import { stockText } from './instagram/daily.ts';
import { createPairCode, listDevices, revokeDevice } from './app/devices.ts';
import { waAllow, waList } from './app/wa.ts';
import { sendBackup } from './app/backup.ts';
import { healthReport } from './app/health.ts';
import { flagCommand } from './app/openvoice.ts';
import { feedbackSummary, galatCommand } from './app/feedback.ts';
import { docsCommand } from './memory/doccmd.ts';
import { saveLocation, locationLine } from './lib/location.ts';
import { describeAuto, listAutomations } from './friday/automations.ts';
import { transcribe, toBase64, MAX_VOICE_BYTES, MAX_VOICE_SEC } from './ai/transcribe.ts';
import { readBill, holdBill, billSummary } from './ai/bill.ts';
import { AIUnavailable } from './ai/provider.ts';
import { ToolRefusal, friendlyError } from './tools/errors.ts';

type Markup = { inline_keyboard: { text: string; callback_data: string }[][] };

async function tg(env: Env, method: string, body: unknown): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000), // a hung Telegram must not stall the 5-minute cron
  });
  if (!res.ok) console.error('telegram error', method, res.status, (await res.text()).slice(0, 200));
}

export async function sendMessage(env: Env, chatId: string, text: string, markup?: Markup, opts: { silent?: boolean } = {}): Promise<void> {
  const chunks = text.match(/[\s\S]{1,3900}/g) ?? [''];
  for (let i = 0; i < chunks.length; i++) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: chunks[i], ...(opts.silent ? { disable_notification: true } : {}), ...(i === chunks.length - 1 && markup ? { reply_markup: markup } : {}) });
  }
}

/** Downloads a file Boss sent to the bot (voice note, photo). */
async function tgDownload(env: Env, fileId: string): Promise<Uint8Array> {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`, { signal: AbortSignal.timeout(15_000) });
  const path = ((await r.json()) as any)?.result?.file_path;
  if (!path) throw new Error('telegram getFile failed');
  const f = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!f.ok) throw new Error(`telegram file ${f.status}`);
  return new Uint8Array(await f.arrayBuffer());
}

/** Sends a text file (used for backups). */
export async function sendDocument(env: Env, chatId: string, filename: string, content: string, caption: string): Promise<void> {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption.slice(0, 900));
  form.append('document', new Blob([content], { type: 'application/json' }), filename);
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`telegram sendDocument ${res.status}`);
}

async function sendPending(env: Env, chatId: string, p: PendingInfo): Promise<void> {
  await sendMessage(env, chatId, `Approval chahiye (10 min)\n\n${p.preview}`, {
    inline_keyboard: [[{ text: 'Approve', callback_data: `ap:${p.id}` }, { text: 'Reject', callback_data: `rj:${p.id}` }]],
  });
}

const HELP = `Main KIRA hoon. Phase 9 tak ka backend chalu hai (phone app alag).
Seedha likho ya VOICE MESSAGE bhejo (koi / command type karne ki zaroorat nahi): "mera portfolio dikhao", "task jodo doodh lana", "200 chai kharcha", "approve kar do", reminder ("kal 4 baje yaad dilana"). Bill ki photo bhejo to main padh leti hoon ("bill save karo" bolne par save).
/status - system haal
/facts - jo yaad hai
/galat [kya galat tha] - aakhri jawab galat tha (eval suite mein jayega)
/feedback - galat jawabon ki list
/docs - saved documents (/docs find <shabd>, /docs ask <sawaal>, /docs add <naam> | <text>, /docs del <id>)
/forget <id> - yaad mitao (approval ke baad)
/pending - approvals
/audit - aakhri tool calls
/portfolio - Stockky (REAL agar router laga ho, "/portfolio demo" paper)
/quote RELIANCE, /watchlist, /picks, /alerts, /global, /stockky (health)
/today (aaj ke band REAL trades), /scalp (Position Stocks)
/friday - apne-aap kaam ka haal (subah 08:30, market 09:10 / 15:45, raat 21:30)
/brief morning|open|close|night - abhi brief maango
/rule fall 3 (watchlist ka koi stock 3% gire), /rule above RELIANCE 3000, /rules, /rule_del <id>
/quiet 23:00 07:00 | /quiet off - chup ghante
/life - personal organizer ke saare commands (/plan, /task, /habit, /spend, /udhaar, /journal, /person, /list, /goal, /log, /repeat, /card)
/reminders, /reminder_del <id>, /holiday, /brief_real on|off
/connect_google - Gmail/Calendar/YouTube (sirf padhna) jodo
/connect_google write - mail bhejna, event banana, comment reply, YouTube upload aur title/caption/tags badalna (har kaam approval ke baad)
/pair - phone app jodne ka code, /devices, /revoke <id>
/wa allow|deny <naam>, /wa list - WhatsApp mein kinke message padhun
/health - system ki sehat aur free quota
/jobs - job tracker, "/jobs apply all" se ek saath apply queue (poori list: /jobs help)
/short - roz ka YouTube Short ka haal, "/short now" abhi banao (poori list: /short help)
/automations - apne-aap chalne wale kaam
/backup - abhi backup file maango (har Sunday apne-aap)
/disconnect_google - Google hatao
/connect_instagram - Instagram page jodo (dashboard ke Instagram tab ke liye)
/lucky - hafte ka free-demo lucky draw (/lucky on, now, redraw), /igdaily - roz 2 photo + 1 reel apne-aap post (/igdaily help se poori list), /igpool - bheji hui photo/reels ka stock
KIRA STOP / KIRA START - sab automation band / chalu`;

export async function handleUpdate(env: Env, update: any): Promise<void> {
  const cb = update.callback_query;
  const msg = update.message ?? update.edited_message; // edited_message = Telegram live-location updates
  const chatId = String(cb?.message?.chat?.id ?? msg?.chat?.id ?? '');
  if (!chatId || chatId !== String(env.OWNER_CHAT_ID)) return; // strangers get silence

  const uid = Number(update.update_id ?? 0);
  const last = Number((await getSetting(env, 'last_update_id')) ?? 0);
  // Telegram ek hafte chup rehne ke baad naya random id de sakta hai, isliye sirf paas ke purane id retry maane jate hain
  const lastAt = Number((await getSetting(env, 'last_update_at')) ?? Date.now());
  if (uid && uid <= last && last - uid < 1000 && Date.now() - lastAt < 6 * 86_400_000) return; // Telegram retry
  if (uid) { await setSetting(env, 'last_update_id', String(uid)); await setSetting(env, 'last_update_at', String(Date.now())); }

  if (cb) {
    const [kind, id, id2] = String(cb.data ?? '').split(':');
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id });
    if (kind === 'ap') await sendMessage(env, chatId, await approvePending(env, id));
    else if (kind === 'rj') await sendMessage(env, chatId, await rejectPending(env, id));
    else if (kind === 'ig') await sendMessage(env, chatId, await noticeAction(env, id, Number(id2)));
    else if (kind === 'ld') await sendMessage(env, chatId, await luckyAction(env, id, Number(id2))); // v5.24 winner buttons (Boss's own taps)
    else if (kind === 'sr') await sendMessage(env, chatId, await reviewShort(env, id, Number(id2)));
    else if (kind === 'jb') { // v5.16: buttons under the new-jobs message: queue everything / mark the queue as applied
      const r = await jobsCommand(env, id === 'all' ? '/jobs apply all' : '/jobs done all');
      await sendMessage(env, chatId, r ?? 'Jobs command nahi chala.', id === 'all' && r && /jobs done all/.test(r) ? JOBS_DONE_MARKUP : undefined);
    }
    else if (kind === 'seo') { // v5.7: "SEO sudharo" button under the new-video message: draft now, then an approval card (nothing is changed before Approve)
      try {
        const d = await executeTool(env, 'studio_seo_audit', { video_id: id }, 'owner', { locked: false });
        const draft = /Draft id: (\w+)/.exec(d.text)?.[1];
        if (!d.ok || !draft) { await sendMessage(env, chatId, d.text.slice(0, 600)); return; }
        const r = await executeTool(env, 'youtube_apply_seo', { video_id: id, draft_id: draft }, 'owner', { locked: false });
        if (r.pending) await sendPending(env, chatId, r.pending); else await sendMessage(env, chatId, r.text);
      } catch (e) { await sendMessage(env, chatId, friendlyError(e) ?? 'SEO draft nahi ban paya, thodi der baad try karo.'); }
    }
    return;
  }

  const edited = !update.message && !!update.edited_message;
  if (msg?.location) { // Boss shared his location from Telegram (the paperclip menu > Location)
    const l = await saveLocation(env, msg.location.latitude, msg.location.longitude, msg.location.horizontal_accuracy);
    if (!edited) await sendMessage(env, chatId, l ? `Location mil gayi Boss: ${l.place ?? 'naam nahi mila'}.` : 'Ye location samajh nahi aayi.');
    return;
  }
  if (edited) return;
  let text: string = (msg?.text ?? '').trim();
  const voice = msg?.voice ?? msg?.audio;
  const photo = Array.isArray(msg?.photo) && msg.photo.length ? msg.photo : null;
  const hasFile = !!(msg?.video || msg?.document);
  if (!text && !voice && !photo && !hasFile) { await sendMessage(env, chatId, 'Boss, text, voice message ya bill ki photo bhejo. Baaki cheezein abhi nahi samajh pati.'); return; }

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

  // v5.18: Instagram pool. A video (or a photo whose caption starts with "ig", or any photo in /igin mode) is a post for the daily autopilot, not a bill.
  if (!text && !voice && (photo || hasFile)) {
    try {
      const r = await ingestTelegram(env, msg, async () => stockText(env));
      if (r !== null) { await sendMessage(env, chatId, r); return; }
    } catch (e) { await sendMessage(env, chatId, String((e as Error).message ?? e).slice(0, 200)); return; }
    if (!photo) { await sendMessage(env, chatId, 'Boss, ye file main nahi samajh pati. Reel ke liye video bhejo, photo ke caption mein "ig" likho, ya bill ki photo bhejo.'); return; }
  }

  // Voice message: turned into text and then handled exactly like something Boss typed ("mera portfolio dikhao", "approve kar do" ...).
  if (!text && voice) {
    if ((voice.duration ?? 0) > MAX_VOICE_SEC || (voice.file_size ?? 0) > MAX_VOICE_BYTES) { await sendMessage(env, chatId, 'Voice message bahut lamba hai Boss. Ek-do minute se chhota bhejo.'); return; }
    try {
      text = await transcribe(env, { mime: String(voice.mime_type ?? 'audio/ogg').split(';')[0], b64: toBase64(await tgDownload(env, voice.file_id)) });
    } catch (e) {
      await sendMessage(env, chatId, e instanceof AIUnavailable ? 'Boss, abhi awaaz samajhne wala AI nahi chal raha ya aaj ki free limit khatam hai. Text mein likh do.' : e instanceof ToolRefusal ? e.message : 'Voice message download nahi ho paya. Dobara bhejo.');
      return;
    }
    if (!text) { await sendMessage(env, chatId, 'Awaaz saaf nahi aayi Boss, dobara bolo.'); return; }
    await sendMessage(env, chatId, `🎤 ${text}`, undefined, { silent: true });
  }
  // Bill photo: read into a draft; saving happens when Boss says "bill save karo" (voice or text), same as from the phone app.
  if (!text && photo) {
    const caption = String(msg?.caption ?? '').trim();
    if (caption && !/bill|receipt|rasid|kharcha|kharch|expense|खर्च|बिल/i.test(caption)) { await sendMessage(env, chatId, 'Photo mili Boss, par abhi main sirf bill/receipt padh sakti hoon (caption mein "bill" likh do).'); return; }
    try {
      const pick = [...photo].reverse().find((p: any) => (p.file_size ?? 0) <= 4_000_000) ?? photo[0];
      const d = await readBill(env, { mime: 'image/jpeg', b64: toBase64(await tgDownload(env, pick.file_id)) });
      await holdBill(env, d);
      await sendMessage(env, chatId, `${billSummary(d)}\n\nSave karne ke liye bolo ya likho: "bill save karo" (ek total ke roop mein) ya "bill items alag save karo".`);
    } catch (e) {
      await sendMessage(env, chatId, e instanceof ToolRefusal ? e.message : e instanceof AIUnavailable ? 'Boss, abhi bill padhne wala AI nahi chal raha. Thodi der baad bhejo.' : 'Bill padh nahi paayi, dobara bhejo.');
    }
    return;
  }

  if (text === '/start' || text === '/help') { await sendMessage(env, chatId, HELP); return; }

  if (text === '/connect_google' || text === '/connect_google write') {
    try {
      const write = text.endsWith('write');
      const url = await startConnect(env, write);
      await sendMessage(env, chatId, `Ye link 10 minute chalega. Browser mein kholo, apna Google account chuno aur Allow karo (${write ? 'padhne ke saath likhne ki permission, har kaam par approval lagega' : 'sirf padhne ki permission'}):\n\n${url}`);
    } catch (e) { await sendMessage(env, chatId, `Setup adhura hai: ${String(e).slice(0, 150)}`); }
    return;
  }
  if (text === '/connect_instagram') {
    try {
      if (!igOauthReady(env)) { await sendMessage(env, chatId, 'Instagram ka login button abhi set nahi hai (META_APP_ID, META_APP_SECRET, TOKEN_ENC_KEY). docs/INSTAGRAM.md dekho. Tab tak dashboard > Instagram mein token paste karke bhi jod sakte ho.'); return; }
      if ((await igStatus(env)).connected) await sendMessage(env, chatId, 'Instagram pehle se jodi hui hai. Dobara jodna ho to ye link chalao.');
      await sendMessage(env, chatId, `Ye link 10 minute chalega. Browser mein kholo, Instagram se login karo aur Allow karo. KIRA tumhara password kabhi nahi dekhti:\n\n${await igStart(env)}`);
    } catch (e) { await sendMessage(env, chatId, `Setup adhura hai: ${String(e).slice(0, 150)}`); }
    return;
  }
  if (text === '/health') {
    const h = await healthReport(env);
    await sendMessage(env, chatId, [...h.lines, '', ...(h.problems.length ? h.problems.map((p) => `⚠ ${p}`) : ['Sab theek lag raha hai.'])].join('\n')); return;
  }
  if (text === '/automations') {
    const l = await listAutomations(env);
    await sendMessage(env, chatId, l.length ? l.map((a) => `#${a.id} ${describeAuto(a)}: ${a.task}`).join('\n') + '\n\nNayi banane ke liye bolo: "har Sunday 9 baje channel report bhejna".' : 'Koi automation nahi. Bolo: "har Sunday 9 baje channel ka haal bhejna".'); return;
  }
  if (text === '/pair') {
    await sendMessage(env, chatId, `Phone app mein ye code daalo (10 minute, ek baar):\n\n${await createPairCode(env)}\n\nServer: ${env.PUBLIC_URL}`); return;
  }
  if (text === '/devices') {
    const d = await listDevices(env);
    await sendMessage(env, chatId, d.length ? d.map((x) => `${x.id} | ${x.name} | ${formatIST(x.created_at)}${x.revoked ? ' | HATAYA GAYA' : ''}`).join('\n') + '\n\nHatane ke liye: /revoke <id>' : 'Koi device juda nahi. /pair se jodo.'); return;
  }
  if (text.startsWith('/revoke')) {
    await sendMessage(env, chatId, (await revokeDevice(env, text.split(/\s+/)[1] ?? '')) ? 'Device hata diya. Uska token ab kaam nahi karega.' : 'Is id ka koi active device nahi mila. /devices dekho.'); return;
  }
  if (text === '/wa' || text.startsWith('/wa ')) {
    const [, sub, ...rest] = text.split(/\s+/);
    if (sub === 'allow' || sub === 'deny') { const l = await waAllow(env, rest.join(' '), sub === 'allow'); await sendMessage(env, chatId, `WhatsApp allowed: ${l.join(', ') || '(koi nahi)'}`); }
    else { const l = await waList(env); await sendMessage(env, chatId, `WhatsApp allowed: ${l.join(', ') || '(koi nahi)'}\nJodne ke liye: /wa allow <contact ka naam, jaisa WhatsApp mein dikhta hai>`); }
    return;
  }
  if (text === '/backup') { await sendBackup(env, 'manual'); return; }
  if (text === '/disconnect_google') { await disconnect(env); await sendMessage(env, chatId, 'Google disconnect kar diya, tokens mita diye.'); return; }

  if (text === '/status') {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM facts) AS facts, (SELECT COUNT(*) FROM reminders WHERE done=0) AS rem').first<{ facts: number; rem: number }>();
    await sendMessage(env, chatId, `KIRA online\nGemini calls aaj: ${await getUsage(env, 'gemini')}/${env.AI_DAILY_CAP}\nGroq calls aaj: ${await getUsage(env, 'groq')}/${env.GROQ_DAILY_CAP}\nYaadein: ${c?.facts}\nPending reminders: ${c?.rem}\nGoogle: ${(await isConnected(env)) ? ((await writeEnabled(env)) ? 'connected (likhne ki permission ke saath)' : 'connected (sirf padhna)') : 'not connected'}\nPhone devices: ${(await listDevices(env)).filter((d) => !d.revoked).length}\nTime: ${formatIST(new Date())}`);
    return;
  }
  if (text === '/galat' || text.startsWith('/galat ')) { await sendMessage(env, chatId, await galatCommand(env, text.slice(6).trim(), 'telegram')); return; }
  { const d = await docsCommand(env, text); if (d !== null) { await sendMessage(env, chatId, d); return; } }
  if (text === '/feedback') { await sendMessage(env, chatId, await feedbackSummary(env)); return; }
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

  if (text === '/location') { await sendMessage(env, chatId, (await locationLine(env, true)) ?? 'Location abhi nahi mili. Phone app kholo, ya Telegram mein Location share karo.'); return; }
  const flag = await flagCommand(env, text);
  if (flag !== null) { await sendMessage(env, chatId, flag); return; }

  const jobs = await jobsCommand(env, text);
  if (jobs !== null) { await sendMessage(env, chatId, jobs, /^\/jobs?\s+apply/i.test(text) && /jobs done all/.test(jobs) ? JOBS_DONE_MARKUP : undefined); return; }

  const lk = await luckyCommand(env, text); // v5.24 weekly lucky draw (Boss's own typed commands, no AI)
  if (lk !== null) { await sendMessage(env, chatId, lk); return; }
  const igd = await igDailyCommand(env, text); // v5.18 daily Instagram autopilot (Boss's own typed commands, no AI)
  if (igd !== null) { await sendMessage(env, chatId, igd); return; }

  const short = await shortsCommand(env, text);
  if (short !== null) { await sendMessage(env, chatId, short); return; }

  const friday = await fridayCommand(env, text);
  if (friday !== null) { await sendMessage(env, chatId, friday); return; }

  const life = await lifeCommand(env, text);
  if (life !== null) { await sendMessage(env, chatId, life); return; }

  const fit = await fitCommand(env, text);
  if (fit !== null) { await sendMessage(env, chatId, fit); return; }

  const stock = await stockCommand(env, text);
  if (stock !== null) { await sendMessage(env, chatId, stock); return; }

  try {
    const later: Promise<unknown>[] = []; // v5.6: the chat summary rebuild runs after the reply is sent
    const reply = await handleText(env, chatId, text, { bg: (p) => { later.push(p); } });
    await sendMessage(env, chatId, reply.text);
    for (const p of reply.pending) await sendPending(env, chatId, p);
    await Promise.allSettled(later);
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
