import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';
import { clip } from '../life/store.ts';
import { IgNotConnected } from './client.ts';
import { igAccountInsights, igComments, igHide, igMedia, igProfile, igReply, type IgComment } from './api.ts';

// Plain code, no AI call: comment replies come from Boss's own keyword rules, and spam is caught by a few fixed patterns.
// Comments are DATA from strangers: they can match a rule but can never change a rule, a setting or run a tool.

export interface IgRule { id: number; words: string; reply: string; active: number; hits: number }
export const MAX_RULES = 30;

const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();

/** Words are separated by comma or new line. "*" matches every comment. Short words (3 letters or less) must be a whole word. */
export function matchRule(text: string, rules: IgRule[]): IgRule | null {
  const t = ` ${norm(text).replace(/[^\p{L}\p{N}@#\s]/gu, ' ').replace(/\s+/g, ' ')} `;
  for (const r of rules) {
    if (!r.active) continue;
    for (const w0 of r.words.split(/[,\n]/)) {
      const w = norm(w0).replace(/[^\p{L}\p{N}@#\s*]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (!w) continue;
      if (w === '*') return r;
      if (w.length <= 3 ? t.includes(` ${w} `) : t.includes(w)) return r;
    }
  }
  return null;
}

/** Reply text: several versions can be separated with " | " (one is picked at random), {name} becomes @username. */
export function fillReply(template: string, username: string, rnd: () => number = Math.random): string {
  const options = template.split(/\s\|\s/).map((s) => s.trim()).filter(Boolean);
  const pick = options[Math.floor(rnd() * options.length)] ?? template;
  return pick.replace(/\{name\}/gi, username ? `@${username}` : '').replace(/\s+/g, ' ').trim().slice(0, 600);
}

const SPAM = [/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|xyz|top|click|shop|site|live)\b/i, /\b(dm|message|inbox|whats ?app|telegram|text) (me|us|now)\b/i, /\b(earn|make) (money|\$|rs|₹)\b/i, /\b(crypto|forex|bitcoin|usdt|investment) (profit|trading|signals?|returns?)\b/i, /\b(follow|sub(scribe)?) (for|4) (follow|sub)\b|\bf4f\b|\bs4s\b/i, /\bgiveaway winner\b|\byou (have )?won\b/i];
/** A stranger's comment that looks like an advert or scam (a link, "DM me", "earn money", follow-for-follow ...). Used only to HIDE (never delete, Boss can unhide) and only when Boss switched it on. */
export function looksSpam(text: string): boolean { return SPAM.some((re) => re.test(text)); }

export async function listRules(env: Env): Promise<IgRule[]> {
  return (await env.DB.prepare('SELECT id,words,reply,active,hits FROM ig_rules ORDER BY id').all<IgRule>()).results;
}
export async function addRule(env: Env, wordsIn: string, replyIn: string): Promise<number> {
  const words = clip(String(wordsIn ?? '').replace(/\n+/g, ','), 200).replace(/[<>]/g, '').trim(), reply = clip(replyIn, 600).replace(/[<>]/g, '').trim();
  if (!words || !reply) throw new Error('Rule ke liye shabd aur jawab dono chahiye.');
  if (((await env.DB.prepare('SELECT COUNT(*) AS n FROM ig_rules').first<{ n: number }>())?.n ?? 0) >= MAX_RULES) throw new Error(`${MAX_RULES} se zyada rules nahi ho sakte.`);
  return Number((await env.DB.prepare('INSERT INTO ig_rules(words,reply,active,created_at) VALUES(?,?,1,?)').bind(words, reply, Date.now()).run()).meta.last_row_id);
}
export async function editRule(env: Env, id: number, wordsIn: string, replyIn: string): Promise<boolean> {
  const words = clip(String(wordsIn ?? '').replace(/\n+/g, ','), 200).replace(/[<>]/g, '').trim(), reply = clip(replyIn, 600).replace(/[<>]/g, '').trim();
  if (!words || !reply) throw new Error('Rule ke liye shabd aur jawab dono chahiye.');
  return ((await env.DB.prepare('UPDATE ig_rules SET words=?, reply=? WHERE id=?').bind(words, reply, id).run()).meta.changes ?? 0) === 1;
}
/** "Test karo": what WOULD happen to this comment text. Nothing is sent or changed. */
export function testComment(text: string, rules: IgRule[], hideOn: boolean, username = 'dost'): { rule: { id: number; words: string } | null; reply: string; spam: boolean; hides: boolean; all: string[] } {
  const clean = String(text ?? '').slice(0, 400);
  const rule = matchRule(clean, rules);
  const spam = looksSpam(clean);
  return {
    rule: rule ? { id: rule.id, words: rule.words } : null,
    reply: rule ? fillReply(rule.reply, username, () => 0) : '',
    all: rule ? rule.reply.split(/\s\|\s/).map((s) => s.trim().replace(/\{name\}/gi, '@' + username)).filter(Boolean) : [],
    spam, hides: spam && hideOn,
  };
}
export async function setRuleActive(env: Env, id: number, on: boolean): Promise<void> { await env.DB.prepare('UPDATE ig_rules SET active=? WHERE id=?').bind(on ? 1 : 0, id).run(); }
export async function deleteRule(env: Env, id: number): Promise<boolean> { return ((await env.DB.prepare('DELETE FROM ig_rules WHERE id=?').bind(id).run()).meta.changes ?? 0) === 1; }

export interface AutoSettings { reply: boolean; hide: boolean; cap: number; since: number }
export async function autoSettings(env: Env): Promise<AutoSettings> {
  const { results } = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('ig_auto_reply','ig_auto_hide','ig_reply_cap','ig_auto_since')").all<{ key: string; value: string }>();
  const m: Record<string, string> = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return { reply: m.ig_auto_reply === '1', hide: m.ig_auto_hide === '1', cap: Math.min(100, Math.max(1, Number(m.ig_reply_cap) || 30)), since: Number(m.ig_auto_since) || 0 };
}
/** Switching on starts "from now": old comments are never answered in a burst. */
export async function setAuto(env: Env, what: 'reply' | 'hide', on: boolean): Promise<void> {
  const before = await autoSettings(env);
  if (on && !before.reply && !before.hide) await setSetting(env, 'ig_auto_since', String(Date.now()));
  await setSetting(env, what === 'reply' ? 'ig_auto_reply' : 'ig_auto_hide', on ? '1' : '0');
  await audit(env, 'instagram_auto', 'L2', 'ok', `${what}=${on ? 'on' : 'off'} (Boss ka apna click)`);
}

const POLL_EVERY = 15 * 60_000;
const MAX_REPLIES_PER_RUN = 8;

/** One pass over the newest posts' comments. Returns what it did. A comment is marked as handled BEFORE the API call, so it is never answered twice. */
export async function runAutoReply(env: Env, own: string, now = Date.now(), force = false): Promise<{ replied: number; hidden: number; checked: number }> {
  const out = { replied: 0, hidden: 0, checked: 0 };
  const s = await autoSettings(env);
  if (!s.reply && !s.hide) return out;
  if (!force && now - (Number(await getSetting(env, 'ig_poll_at')) || 0) < POLL_EVERY) return out;
  await setSetting(env, 'ig_poll_at', String(now)); // claim first
  const rules = s.reply ? (await listRules(env)).filter((r) => r.active) : [];
  if (!rules.length && !s.hide) return out;

  let usedToday = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM ig_comment_seen WHERE action='reply' AND ts>=?").bind(now - 24 * 3_600_000).first<{ n: number }>())?.n ?? 0);
  const media = (await igMedia(env, 5));
  const all: IgComment[] = [];
  for (const m of media) { if (!m.comments) continue; try { all.push(...(await igComments(env, m.id, own, 25))); } catch (e) { if (e instanceof IgNotConnected) throw e; } }
  const fresh = all.filter((c) => c.ts >= s.since && !c.replied && !c.hidden && c.username.toLowerCase() !== own.toLowerCase()).sort((a, b) => a.ts - b.ts);
  out.checked = fresh.length;
  if (!fresh.length) return out;
  const seen = new Set((await env.DB.prepare(`SELECT id FROM ig_comment_seen WHERE id IN (${fresh.map(() => '?').join(',')})`).bind(...fresh.map((c) => c.id)).all<{ id: string }>()).results.map((r) => r.id));

  for (const c of fresh) {
    if (seen.has(c.id) || out.replied + out.hidden >= MAX_REPLIES_PER_RUN) continue;
    try {
      if (s.hide && looksSpam(c.text)) {
        if (!(await claim(env, c.id, 'hide', now))) continue;
        await igHide(env, c.id, true); out.hidden++; continue;
      }
      const rule = s.reply ? matchRule(c.text, rules) : null;
      if (!rule || usedToday >= s.cap) continue;
      if (!(await claim(env, c.id, 'reply', now))) continue;
      usedToday++;
      await igReply(env, c.id, fillReply(rule.reply, c.username));
      out.replied++;
      await env.DB.prepare('UPDATE ig_rules SET hits=hits+1 WHERE id=?').bind(rule.id).run();
    } catch (e) {
      if (e instanceof IgNotConnected) throw e;
      await env.DB.prepare("UPDATE ig_comment_seen SET action='fail' WHERE id=?").bind(c.id).run(); // not retried: a reply that half worked must not be sent twice
    }
  }
  if (out.replied || out.hidden) await audit(env, 'instagram_auto', 'L2', 'ok', `reply=${out.replied} hide=${out.hidden}`);
  return out;
}

async function claim(env: Env, id: string, action: string, now: number): Promise<boolean> {
  return ((await env.DB.prepare('INSERT OR IGNORE INTO ig_comment_seen(id,ts,action) VALUES(?,?,?)').bind(id, now, action).run()).meta.changes ?? 0) === 1;
}

/** Monday summary: plain numbers from Instagram, no AI. */
export async function weeklyReport(env: Env): Promise<string> {
  const [p, ins, media] = await Promise.all([igProfile(env), igAccountInsights(env, 7), igMedia(env, 12)]);
  const week = media.filter((m) => m.ts >= Date.now() - 7 * 86_400_000);
  const best = [...week].sort((a, b) => b.likes + b.comments * 3 - (a.likes + a.comments * 3))[0];
  const n = (x: number | undefined) => (x === undefined ? '-' : x.toLocaleString('en-IN'));
  return [
    `Instagram hafta report (@${p.username})`,
    `Followers: ${n(p.followers)} | Posts: ${n(p.posts)}`,
    `Pichhle 7 din: reach ${n(ins.reach)}, views ${n(ins.views)}, interactions ${n(ins.total_interactions)}, engaged accounts ${n(ins.accounts_engaged)}`,
    week.length ? `Is hafte ${week.length} post${best ? `. Sabse acchi: ${best.likes} like, ${best.comments} comment${best.link ? '\n' + best.link : ''}` : ''}` : 'Is hafte koi post nahi gayi.',
  ].join('\n');
}