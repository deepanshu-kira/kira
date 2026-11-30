import type { Env } from '../types.ts';
import { gget } from './client.ts';
import { extractBody, headerMap } from './util.ts';
import { isBlockedMail } from '../security/filter.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
export interface MailItem { id: string; from: string; subject: string; date: string; snippet: string }

/** Unread, non-promo mail from the last 3 days. OTP/bank/password mails are dropped HERE, before any AI sees them. */
export async function unreadMails(env: Env, max = 8): Promise<{ items: MailItem[]; hidden: number }> {
  const q = encodeURIComponent('is:unread newer_than:3d -category:promotions -category:social -category:forums');
  const list = await gget(env, `${API}?q=${q}&maxResults=${max}`);
  const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
  const meta = await Promise.all(ids.map((id) =>
    gget(env, `${API}/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
  const items: MailItem[] = [];
  let hidden = 0;
  for (const m of meta) {
    const h = headerMap(m.payload?.headers);
    const it = { id: m.id as string, from: h.from ?? '', subject: h.subject ?? '(no subject)', date: h.date ?? '', snippet: String(m.snippet ?? '') };
    if (isBlockedMail(it.subject, it.from, it.snippet)) hidden++;
    else items.push(it);
  }
  return { items, hidden };
}

export async function readMail(env: Env, id: string): Promise<MailItem & { body: string } | null> {
  const m = await gget(env, `${API}/${id}?format=full`);
  const h = headerMap(m.payload?.headers);
  const body = extractBody(m.payload).slice(0, 3000);
  const it = { id: m.id as string, from: h.from ?? '', subject: h.subject ?? '(no subject)', date: h.date ?? '', snippet: String(m.snippet ?? '') };
  if (isBlockedMail(it.subject, it.from, body)) return null;
  return { ...it, body };
}

export const IMPORTANT_Q = 'is:unread is:important newer_than:1d -category:promotions -category:social -category:forums';

/**
 * Mails matching `q` whose id is NOT in `skip`. Lists ids first (1 call) and fetches headers only for new ones,
 * so a quiet inbox costs a single request. OTP/bank/password mails are dropped here, before any text leaves this function.
 */
export async function newMails(env: Env, q: string, skip: ReadonlySet<string>, maxNew = 5): Promise<{ items: MailItem[]; hidden: number; allIds: string[]; more: number }> {
  const list = await gget(env, `${API}?q=${encodeURIComponent(q)}&maxResults=15`);
  const allIds: string[] = (list.messages ?? []).map((m: any) => m.id);
  const fresh = allIds.filter((id) => !skip.has(id));
  const take = fresh.slice(0, maxNew);
  const meta = await Promise.all(take.map((id) =>
    gget(env, `${API}/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
  const items: MailItem[] = [];
  let hidden = 0;
  for (const m of meta) {
    const h = headerMap(m.payload?.headers);
    const it = { id: m.id as string, from: h.from ?? '', subject: h.subject ?? '(no subject)', date: h.date ?? '', snippet: String(m.snippet ?? '') };
    if (isBlockedMail(it.subject, it.from, it.snippet)) hidden++; else items.push(it);
  }
  return { items, hidden, allIds, more: Math.max(0, fresh.length - take.length) };
}

/** "Name <a@b.c>" -> "Name" */
export const senderName = (from: string) => (from.replace(/<[^>]*>/g, '').replace(/["']/g, '').trim() || from).slice(0, 40);
