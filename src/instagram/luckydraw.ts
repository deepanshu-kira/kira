import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';
import { alertBoss } from '../alert.ts';
import { proactive } from '../friday/notify.ts';
import { clip } from '../life/store.ts';
import { igStatus } from './client.ts';
import { igCommenters, igMedia, type IgMedia } from './api.ts';
import { triggerManual, type Result } from './manual.ts';

// v5.24 WEEKLY LUCKY DRAW (docs/LUCKY_DRAW.md). The website (scaleara.in, Cloudflare Pages) keeps the entries and the winners list; KIRA does the Instagram part.
// People follow, like and comment on the lucky draw reel, then fill the entry form on the website. When the draw closes KIRA (1) reads who really commented on the reel
// (the official API only gives comments, never likes or followers), (2) tells the website, (3) asks it to pick ONE winner at random, (4) tells Boss on Telegram.
// The website shows the winner by itself. All of this runs only while Boss's own switch (`ig_lucky_on`) is ON (dashboard click or "/lucky on"); the AI can not switch it
// and it is not a tool. Entry data and winner names are stranger text: they go to Telegram as plain text only and never into an AI call (the card topic is cleaned first).
// Calls to the website use the shared secret SCALEARA_KEY (the website calls it KIRA_KEY) and never follow redirects (a redirect would drop the secret).

export interface LdEntry { id: number; ig_handle: string; followed: number; liked: number; commented: number; comment_ok: number; comment_manual: number; status: string; created_at: string }
export interface LdWinner { name: string; handle: string; biz: string; rule: string; pool: number; total: number; at: number }
export interface LdDraw { id: number; week: string; status: string; prize: string; starts_at: number; closes_at: number; post_url: string; media_id: string; verified_at: number; winner: LdWinner | null; entries: LdEntry[] }
export interface LdState { now: number; on: boolean; current: number; draws: LdDraw[] }
export interface LdPick { ok: boolean; empty?: boolean; entries?: number; winner?: { entry: number; name: string; phone: string; handle: string; business: string; need: string; city: string; details: string }; rule?: string; pool?: number; total?: number; error?: string }

const POLL_MS = 14 * 60_000, VERIFY_MS = 60 * 60_000, WAIT_FOR_CHECK_MS = 3 * 3_600_000;

export function siteBase(env: Env): string {
  const raw = (env.SCALEARA_URL || 'https://scaleara.in').trim();
  try { const u = new URL(raw.includes('://') ? raw : 'https://' + raw); return u.protocol === 'https:' && !u.username ? u.origin : ''; } catch { return ''; }
}
export const ldReady = (env: Env): boolean => (env.SCALEARA_KEY ?? '').length >= 20 && !!siteBase(env);
export const luckyOn = async (env: Env): Promise<boolean> => (await getSetting(env, 'ig_lucky_on')) === '1';
export async function setLuckyOn(env: Env, on: boolean): Promise<void> { await setSetting(env, 'ig_lucky_on', on ? '1' : '0'); await setSetting(env, 'ld_last_poll', '0'); }

export async function saCall(env: Env, method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  if (!ldReady(env)) throw new Error('SCALEARA_KEY secret set nahi hai (docs/LUCKY_DRAW.md).');
  const res = await fetch(siteBase(env) + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${env.SCALEARA_KEY}`, 'content-type': 'application/json', 'user-agent': 'KIRA' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.status >= 300 && res.status < 400) throw new Error('Website address redirect ho raha hai. SCALEARA_URL mein seedha https://scaleara.in likho (www ke bina).');
  if (res.status === 404) throw new Error('Website par KIRA_KEY set nahi hai (ya lucky draw files deploy nahi hue).');
  if (res.status === 403) throw new Error('Website ne key mana kar di: SCALEARA_KEY aur website ka KIRA_KEY same hone chahiye.');
  const d = (await res.json().catch(() => null)) as any;
  if (!res.ok || !d) throw new Error(String(d?.error ?? `website ne ${res.status} diya`).slice(0, 160));
  return d;
}
export const ldState = (env: Env): Promise<LdState> => saCall(env, 'GET', '/api/kira/draw');

// ---------------------------------------------------------------- Instagram side
const shortcode = (u: string): string => /instagram\.com\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)/i.exec(u)?.[1] ?? '';
export const isInstagramLink = (u: string): boolean => !!shortcode(u) && /^https:\/\/(www\.)?instagram\.com\//i.test(u);

/** The Instagram post of this week's draw: the link on the website if there is one, else the newest recent post whose caption says "lucky draw". Tells the website what it found. */
export async function resolveMedia(env: Env, d: LdDraw): Promise<{ id: string; link: string } | null> {
  if (/^\d{5,25}$/.test(d.media_id) && d.post_url) return { id: d.media_id, link: d.post_url };
  const media: IgMedia[] = await igMedia(env, 40);
  const want = shortcode(d.post_url);
  const m = want ? media.find((x) => shortcode(x.link) === want)
    : media.filter((x) => /lucky[\s-]*draw/i.test(x.caption) && x.ts >= d.starts_at - 3 * 86_400_000).sort((a, b) => b.ts - a.ts)[0];
  if (!m || !/^https:\/\/(www\.)?instagram\.com\//i.test(m.link)) return null;
  await saCall(env, 'POST', '/api/kira/draw', { action: 'set_media', draw_id: d.id, media_id: m.id, post_url: m.link });
  return { id: m.id, link: m.link };
}

export interface Checked { ok: boolean; why?: 'media' | 'too-many' | 'instagram'; matched?: number; total?: number }
/** Reads the commenters of the draw reel and tells the website which entries match. Never marks anything when the list is incomplete. */
export async function verifyDraw(env: Env, d: LdDraw, now = Date.now()): Promise<Checked> {
  if (!(await igStatus(env)).connected) return { ok: false, why: 'instagram' };
  const m = await resolveMedia(env, d);
  if (!m) return { ok: false, why: 'media' };
  const r = await igCommenters(env, m.id, 25);
  if (!r.complete) return { ok: false, why: 'too-many' };
  const res = await saCall(env, 'POST', '/api/kira/draw', { action: 'verify', draw_id: d.id, handles: r.users });
  await setSetting(env, 'ld_last_verify', String(now));
  return { ok: true, matched: Number(res.matched) || 0, total: Number(res.total) || 0 };
}

// ---------------------------------------------------------------- messages (plain text for Boss, stranger text cleaned)
const clean = (s: unknown, n: number): string => clip(String(s ?? '').replace(/https?:\/\/\S+|www\.\S+/gi, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), n);
export const waLink = (phone: string): string => { const d = phone.replace(/\D/g, ''); return `https://wa.me/${d.length === 10 ? '91' + d : d}`; };

export function winnerMessage(week: string, w: NonNullable<LdPick['winner']>, p: LdPick): string {
  return [
    `Lucky draw ka winner mil gaya, Boss (hafta ${week}):`,
    `${clean(w.name, 40)} (Instagram: ${clean(w.handle, 30)})`,
    `Business: ${clean(w.business, 60)}${w.city ? ', ' + clean(w.city, 30) : ''}`,
    `Zaroorat: ${clean(w.need, 60)}${w.details ? ' | ' + clean(w.details, 140) : ''}`,
    `Phone: ${clean(w.phone, 20)}  WhatsApp: ${waLink(w.phone)}`,
    `${p.total} entry mein se ${p.pool} valid thi (${p.rule}); random se chuna gaya. Website par winner apne-aap dikh raha hai.`,
    'Announce karne se pehle winner ki profile kholkar dekho ki wo @scaleara ko follow karta hai (Instagram follow ki list API se nahi milti). Galat ho to niche "Redraw" dabao.',
  ].join('\n');
}
const winnerButtons = (drawId: number) => ({ inline_keyboard: [[{ text: 'Winner valid nahi: Redraw', callback_data: `ld:redraw:${drawId}` }, { text: 'Winner card banao', callback_data: `ld:card:${drawId}` }]] });

async function report(env: Env, d: LdDraw, p: LdPick): Promise<void> {
  if (p.empty) { await proactive(env, 'instagram', `Lucky draw (hafta ${d.week}): koi entry nahi aayi, isliye winner nahi chuna. Agla draw agle hafte.`, 'normal'); return; }
  if (!p.winner) return;
  await setSetting(env, 'ld_last_result', JSON.stringify({ week: d.week, at: Date.now(), name: clean(p.winner.name, 40), rule: p.rule, pool: p.pool, total: p.total }));
  await audit(env, 'instagram_lucky', 'L2', 'winner', `hafta ${d.week} (Boss ka lucky switch)`);
  await proactive(env, 'instagram', winnerMessage(d.week, p.winner, p), 'normal', winnerButtons(d.id));
}

// ---------------------------------------------------------------- the draw itself
/** Closed draw: check the comments, then ask the website to pick. Waits (up to 3 hours) if the check is impossible, so nobody is dropped only because Instagram was down. */
export async function finishDraw(env: Env, d: LdDraw, now = Date.now(), skipWait = false): Promise<string> {
  if (d.entries.length) {
    let c: Checked;
    try { c = await verifyDraw(env, d, now); } catch (e) { c = { ok: false, why: 'instagram' }; console.error('lucky verify failed', String(e).slice(0, 120)); }
    if (!c.ok && !skipWait && now - d.closes_at < WAIT_FOR_CHECK_MS) {
      const why = c.why === 'media' ? 'Is hafte ki lucky draw reel ka link nahi mila. Website admin > Lucky draw mein reel ka link daalo, ya Telegram par "/lucky reel <link>" bhejo.'
        : c.why === 'too-many' ? 'Reel par 1250 se zyada comments hain, KIRA sab nahi padh sakti.' : 'Instagram se comments nahi padh paayi (login/limit).';
      await alertBoss(env, 'ld_verify', `Lucky draw (hafta ${d.week}) band ho gaya par comments check nahi ho paaye. ${why} Main 3 ghante tak dobara try karungi, uske baad entries ke apne tick par draw kar dungi.`);
      return 'comments check nahi hue, dobara try karungi';
    }
  }
  const p = (await saCall(env, 'POST', '/api/kira/draw', { action: 'draw', draw_id: d.id })) as LdPick;
  if (!p.ok) return p.error ?? 'draw nahi hua';
  await report(env, d, p);
  return p.empty ? 'koi entry nahi thi' : 'winner chun liya';
}

export async function luckyTick(env: Env, now = Date.now()): Promise<void> {
  if (!ldReady(env)) return;
  const nextClose = Number(await getSetting(env, 'ld_next_close')) || 0, last = Number(await getSetting(env, 'ld_last_poll')) || 0;
  if (now - last < POLL_MS && !(nextClose && now >= nextClose && now - last >= 4 * 60_000)) return; // idle tick = one settings read
  await setSetting(env, 'ld_last_poll', String(now)); // claim first
  const st = await ldState(env);
  const open = st.draws.filter((x) => x.status === 'open').sort((a, b) => a.closes_at - b.closes_at);
  await setSetting(env, 'ld_next_close', String(open.find((x) => x.closes_at > now)?.closes_at ?? 0));
  if (!st.on) return; // Boss switched the draw OFF on the website
  const lastVerify = Number(await getSetting(env, 'ld_last_verify')) || 0;
  for (const d of open) {
    if (d.closes_at > now) { // taking entries: show Boss a fresh "comment-verified" number on the dashboard about once an hour
      if (d.entries.length && now - lastVerify >= VERIFY_MS) await verifyDraw(env, d, now).catch((e) => console.error('lucky verify failed', String(e).slice(0, 120)));
      continue;
    }
    const day = `${d.id}:${Math.floor(now / 3_600_000)}`; // one attempt per draw per hour
    const claim = await env.DB.prepare("INSERT OR IGNORE INTO job_runs(job,day,ts,status) VALUES('ld_draw',?,?,'running')").bind(day, now).run();
    if ((claim.meta.changes ?? 0) !== 1) continue;
    const r = await finishDraw(env, d, now);
    await env.DB.prepare("UPDATE job_runs SET status=? WHERE job='ld_draw' AND day=?").bind(r === 'winner chun liya' || r === 'koi entry nahi thi' ? 'ok' : 'retry', day).run();
  }
}

// ---------------------------------------------------------------- settings + entry list (dashboard only; entry data is passed through, never stored in KIRA or given to an AI)
export interface LdEntryFull { id: number; name: string; phone: string; email: string; ig_handle: string; business: string; city: string; need: string; details: string; comment_ok: number; comment_manual: number; status: string; notes: string; created_at: number }
export interface LdManage { ok: boolean; error?: string; settings: { prize: string; dow: number; time: string; on: boolean }; draws: { id: number; week: string; status: string; total: number }[]; draw: { id: number; week: string; status: string; prize: string; closes_at: number }; entries: LdEntryFull[] }
const manageCall = async (env: Env, method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> => {
  try { return await saCall(env, method, path, body); }
  catch (e) { if (/KIRA_KEY set nahi/.test(String((e as Error).message))) throw new Error('Website ka naya code deploy nahi hua (scaleara-main mein "npm run deploy" chalao), ya website par KIRA_KEY set nahi hai.'); throw e; }
};
export const luckyManage = (env: Env, drawId?: number): Promise<LdManage> => manageCall(env, 'GET', `/api/kira/manage${drawId ? '?draw=' + drawId : ''}`);
export async function luckySaveSettings(env: Env, b: Record<string, unknown>): Promise<string> {
  const prize = String(b.prize ?? '').trim().slice(0, 160), time = String(b.time ?? '').trim(), dow = Number(b.dow);
  if (!prize) throw new Error('Inaam ka text likho.');
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(dow) || dow < 0 || dow > 6) throw new Error('Din aur samay sahi chuno.');
  const r = await manageCall(env, 'POST', '/api/kira/manage', { action: 'settings', prize, dow, time });
  await setSetting(env, 'ld_next_close', '0'); await setSetting(env, 'ld_last_poll', '0'); // the closing time may have moved: look again on the next tick
  return r.movable === false ? 'Save ho gaya. Ye draw band ho chuka hai, isliye naye niyam agle draw se lagenge.' : 'Save ho gaya. Website par turant dikhega.';
}
export async function luckyEntry(env: Env, id: number, act: 'block' | 'unblock'): Promise<string> {
  await manageCall(env, 'POST', '/api/kira/manage', { action: 'entry', id, act });
  return act === 'block' ? 'Entry block ho gayi: draw mein nahi ginegi.' : 'Entry wapas draw mein hai.';
}

// ---------------------------------------------------------------- what Boss sees
export interface LuckyView { configured: boolean; on: boolean; instagram: boolean; error?: string; website_on?: boolean; draw?: { id: number; week: string; status: string; closes_at: number; entries: number; verified: number; reel: boolean; post_url: string; prize: string }; last_winner?: { week: string; name: string; rule: string; at: number } | null; last_check: number; kira_ok: boolean }
export async function luckyView(env: Env, now = Date.now()): Promise<LuckyView> {
  const base = { configured: ldReady(env), on: await luckyOn(env), instagram: (await igStatus(env)).connected, last_check: Number(await getSetting(env, 'ld_last_poll')) || 0, kira_ok: true };
  if (!base.configured) return { ...base, kira_ok: false, error: 'SCALEARA_KEY secret set nahi hai.' };
  try {
    const st = await ldState(env);
    const open = st.draws.filter((x) => x.status === 'open').sort((a, b) => a.closes_at - b.closes_at)[0] ?? st.draws[0];
    const lw = st.draws.find((x) => x.status === 'drawn' && x.winner);
    return { ...base, website_on: st.on, draw: open ? { id: open.id, week: open.week, status: open.status, closes_at: open.closes_at, entries: open.entries.filter((e) => e.status === 'valid' || e.status === 'winner').length, verified: open.entries.filter((e) => e.comment_ok || e.comment_manual).length, reel: !!open.media_id, post_url: open.post_url, prize: clean(open.prize, 160) } : undefined, last_winner: lw?.winner ? { week: lw.week, name: clean(lw.winner.name, 40), rule: lw.winner.rule, at: lw.winner.at } : null };
  } catch (e) { return { ...base, kira_ok: false, error: String((e as Error).message ?? e).slice(0, 200) }; }
}

export async function luckyStatusText(env: Env, now = Date.now()): Promise<string> {
  const v = await luckyView(env, now);
  const at = (ms: number) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  const L = [`Lucky draw (apne-aap): ${v.on ? 'ON' : 'OFF'}`];
  if (!v.configured) return [...L, 'SCALEARA_KEY secret set nahi hai, isliye website se baat nahi ho sakti. docs/LUCKY_DRAW.md dekho.'].join('\n');
  if (v.error) return [...L, `Website se jawab nahi mila: ${v.error}`].join('\n');
  if (!v.instagram) L.push('Instagram jodi nahi hai: comments check nahi honge.');
  if (v.draw) L.push(`Hafta ${v.draw.week}: ${v.draw.entries} entry, ${v.draw.verified} ka comment verify hua. Band hoga: ${at(v.draw.closes_at)} IST.`, v.draw.reel ? `Reel mil gayi: ${v.draw.post_url}` : 'Reel ka link abhi nahi mila (/lucky reel <link>).');
  if (v.website_on === false) L.push('Website par draw band hai (admin > Lucky draw).');
  if (v.last_winner) L.push(`Pichhla winner: ${v.last_winner.name} (hafta ${v.last_winner.week}, ${v.last_winner.rule}).`);
  L.push(v.on ? 'KIRA closing ke baad comments check karke winner chunegi aur tumhe yahan bata degi.' : 'Chalu karne ke liye: /lucky on');
  return L.join('\n');
}

/** "Draw now" for a draw that has already closed (an early draw is done in the website admin, which asks first). */
export async function luckyNow(env: Env, now = Date.now()): Promise<string> {
  const st = await ldState(env);
  const d = st.draws.filter((x) => x.status === 'open' && x.closes_at <= now).sort((a, b) => a.closes_at - b.closes_at)[0];
  if (!d) return 'Abhi koi draw band hua nahi hai (ya pehle hi ho chuka). Closing se pehle draw karna ho to website admin > Lucky draw > "Draw early".';
  return finishDraw(env, d, now, true);
}

export async function luckyRedraw(env: Env, drawId?: number, now = Date.now()): Promise<string> {
  const st = await ldState(env);
  const d = drawId ? st.draws.find((x) => x.id === drawId) : st.draws.find((x) => x.status === 'drawn');
  if (!d || d.status !== 'drawn') return 'Redraw ke liye koi pura hua draw nahi mila.';
  const p = (await saCall(env, 'POST', '/api/kira/draw', { action: 'redraw', draw_id: d.id })) as LdPick;
  if (!p.ok) return p.error ?? 'redraw nahi hua';
  await report(env, d, p);
  return p.empty ? 'Koi aur valid entry nahi bachi.' : 'Naya winner chun liya, upar message dekho.';
}

/** "/lucky reel <instagram link>": tells the website which post this week's draw is about. */
export async function luckySetReel(env: Env, url: string): Promise<string> {
  if (!isInstagramLink(url)) return 'Ye Instagram reel/post ka link nahi lag raha (https://www.instagram.com/reel/...).';
  const st = await ldState(env);
  const d = st.draws.filter((x) => x.status === 'open').sort((a, b) => a.closes_at - b.closes_at).find((x) => x.closes_at > Date.now()) ?? st.draws.find((x) => x.id === st.current);
  if (!d) return 'Website par abhi koi draw khula nahi hai.';
  const m = (await igMedia(env, 50)).find((x) => shortcode(x.link) === shortcode(url));
  if (!m) return 'Ye post tumhare Instagram account ki haal ki posts mein nahi mili. Link check karo (sirf apne @scaleara ki post chalegi).';
  await saCall(env, 'POST', '/api/kira/draw', { action: 'set_media', draw_id: d.id, media_id: m.id, post_url: m.link });
  return `Theek hai: hafta ${d.week} ka lucky draw is reel par chalega. Entry wale unhi ke comments ginenge jo isi reel par honge.`;
}

// ---------------------------------------------------------------- reel + card ideas for the pipeline (Boss's own click starts them)
const safeWord = (s: unknown, n: number): string => String(s ?? '').replace(/[^\p{L}\p{N} .&'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function luckyReelTopic(prize: string, closesLabel: string): string {
  return [
    `WEEKLY LUCKY DRAW REEL for ScaleAra. A 30 to 35 second Hinglish story reel (characters: Raju bhaiya the shop owner, Ara the guide).`,
    `Offer (facts you may use): every week ONE person wins a FREE demo service from ScaleAra. Prize: ${safeWord(prize, 120) || 'a free demo service'}. Entry is FREE, no purchase needed. This draw closes ${safeWord(closesLabel, 40)}.`,
    `How to enter (say it clearly, in this order): 1) Follow the page. 2) Like this reel. 3) Comment on this reel (for example DEMO and your business name). 4) Fill the free entry form on the website, link in bio, using the same Instagram username.`,
    `Story: scene 1 Raju is worried his shop has no website or online customers. Scene 2 he sees the ScaleAra free demo lucky draw. Scene 3 Ara shows the 4 simple steps. Scene 4 Raju does them on his phone. Scene 5 Ara: one winner every week, the winner is picked by computer at random, shown on the website. Last scene: "Follow, like, comment, form bharo. Link bio mein."`,
    `Never promise that anyone will win. Never show a winner or a number of entries. On screen in the last scene: "Free entry. Link in bio". The reel note must contain the words "Lucky draw".`,
  ].join('\n').slice(0, 1480);
}
export function winnerCardTopic(name: string, biz: string, nextClose: string): string {
  return [
    `WINNER ANNOUNCEMENT CARD for the ScaleAra weekly free demo lucky draw.`,
    `Headline: "Lucky draw winner". Name to show: ${safeWord(name, 40)}${biz ? ` from ${safeWord(biz, 40)}` : ''}. Say congratulations and that the winner gets a FREE demo.`,
    `Sub line: "Agla draw ${safeWord(nextClose, 40)}. Entry free, link in bio." Use only these facts. The card note must contain the words "Lucky draw".`,
  ].join('\n').slice(0, 900);
}

export async function luckyMakeReel(env: Env, now = Date.now()): Promise<Result> {
  let prize = 'a free demo service', closes = 'this Sunday evening';
  try { const st = await ldState(env); const d = st.draws.find((x) => x.id === st.current) ?? st.draws[0]; if (d) { prize = d.prize || prize; closes = new Date(d.closes_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST'; } } catch { /* the reel can still be made with the general wording */ }
  return triggerManual(env, 'reel', luckyReelTopic(prize, closes), now, 'story');
}
export async function luckyMakeCard(env: Env, drawId?: number, now = Date.now()): Promise<Result> {
  const st = await ldState(env);
  const d = drawId ? st.draws.find((x) => x.id === drawId) : st.draws.find((x) => x.status === 'drawn');
  if (!d?.winner) return { ok: false, message: 'Card ke liye koi winner nahi mila.' };
  const next = st.draws.find((x) => x.status === 'open' && x.closes_at > now);
  return triggerManual(env, 'photo', winnerCardTopic(d.winner.name, d.winner.biz, next ? new Date(next.closes_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long' }) : 'agle hafte'), now);
}

/** Telegram button presses (ld:redraw:<id>, ld:card:<id>): Boss's own taps. */
export async function luckyAction(env: Env, action: string, drawId: number): Promise<string> {
  try {
    if (action === 'redraw') return await luckyRedraw(env, drawId);
    if (action === 'card') return (await luckyMakeCard(env, drawId)).message;
    return 'Ye button samajh nahi aaya.';
  } catch (e) { return String((e as Error).message ?? e).slice(0, 200); }
}
