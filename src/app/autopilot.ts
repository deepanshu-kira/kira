// Autopilot (v5.0): Boss's own switch. OFF (default): every send/change waits for Approve, shown with its full content inside the chat.
// ON: the "reach another person" actions below run at once when Boss himself asked for them in a live chat turn, and the result shows
// exactly what was sent. It never applies to unattended automations, teammates, locked phones, eval runs, deletes, YouTube uploads, public/schedule/caption/channel-text changes,
// alert rules, or to a turn (or the next 10 minutes) in which KIRA has read mail, comments, web pages or documents: that text could be
// trying to give her orders. The AI can never switch it: only Boss's own /autopilot command, the app Settings or the dashboard can.
import type { Env } from '../types.ts';
import { audit, getSetting, setSetting } from '../db.ts';

export const AUTO_OK = new Set(['mail_send', 'mail_send_reply', 'phone_sms_send', 'phone_wa_send', 'phone_call', 'wa_reply', 'calendar_create', 'youtube_reply', 'phone_dial', 'phone_sms', 'phone_wa_new',
  // v5.2 YouTube: small, reversible channel changes only. Delete, public/schedule, captions and channel text always need a real Approve.
  'youtube_update', 'youtube_apply_seo', 'youtube_playlist_create', 'youtube_playlist_add', 'youtube_comment_post', 'youtube_reply_batch', 'youtube_comment_moderate']);

/** Tools whose output is text written by other people or sites. After one of them runs, the rest of that turn needs a real Approve. */
export const UNTRUSTED_SOURCES = new Set(['mail_unread', 'mail_read', 'mail_find_contact', 'youtube_comments', 'news_search', 'read_url', 'web_ask', 'web_learn', 'doc_search', 'skill_wiki', 'team_ask',
  'youtube_video_comments', 'studio_reply_drafts', 'studio_mood', 'youtube_rivals', 'youtube_keywords', 'studio_keyword_plan', 'youtube_analyze_video', 'studio_idea_lab', 'studio_idea_brief',
  'instagram_comments']);

const TAINT_MS = 10 * 60_000;
/** Remember (in D1, so it also covers the next chat turn and Live voice) that text from other people was read just now. */
export async function markTainted(env: Env): Promise<void> { await setSetting(env, 'taint_at', String(Date.now())); }
export async function recentlyTainted(env: Env): Promise<boolean> {
  return Date.now() - Number((await getSetting(env, 'taint_at')) ?? 0) < TAINT_MS;
}

export async function autopilotOn(env: Env): Promise<boolean> {
  return (await getSetting(env, 'autopilot')) === '1'; // default OFF
}

export async function setAutopilot(env: Env, on: boolean): Promise<void> {
  await setSetting(env, 'autopilot', on ? '1' : '0');
  await audit(env, 'autopilot', 'L3', on ? 'on' : 'off');
}

export const AUTOPILOT_HELP = 'ON hone par mail/SMS/WhatsApp/call/calendar jaise kaam, jo aap khud chat mein kahein, bina Approve dabaye chalte hain (aur chat mein dikh jaate hain ki kya bheja). Mail, comment ya web padhne ke baad ke 10 minute, automation mein, aur delete/upload mein hamesha Approve lagega.';

/** /autopilot [on|off]. Returns null for any other text. */
export async function autopilotCommand(env: Env, text: string): Promise<string | null> {
  const [cmd, arg] = text.trim().split(/\s+/);
  if (cmd?.toLowerCase().replace(/^\//, '').replace(/@\w+$/, '') !== 'autopilot') return null;
  if (arg !== 'on' && arg !== 'off') return `Autopilot: ${(await autopilotOn(env)) ? 'ON' : 'OFF'}\n${AUTOPILOT_HELP}\n\n/autopilot on|off`;
  await setAutopilot(env, arg === 'on');
  return arg === 'on' ? `Autopilot ON. ${AUTOPILOT_HELP}` : 'Autopilot OFF. Ab har bhejne wale kaam par Approve lagega.';
}
