// Direct intents: plain-code shortcuts for the things Boss asks most. No AI call, so they answer in about a second and
// REAL portfolio numbers are never sent to any AI provider. Anything not matched here goes to the normal AI agent.
import { parseQuickEntry } from '../life/logic.ts';
import { aliasStocks, canonLead, canonicalApp, canonicalHinglish, fixTypos, normalizeForMatch, romanizeCommands } from '../lib/lang.ts';

// 'quick' = a plain sentence that writes one organizer entry ("kharcha 200 chai", "task report kal"): run by life/quick.ts, still no AI call.
export type Intent = { kind: 'cmd'; text: string } | { kind: 'tool'; name: string; args: Record<string, unknown> } | { kind: 'quick'; text: string };

/** Commands the new voice shortcuts can run that show PRIVATE data. On a locked phone (and /voice_open off) they wait for unlock, like the REAL portfolio does. */
export const LOCK_PRIVATE = /^\/(notes|spent|habits|goals|rules|alerts|facts)\b/;

const FIT_NUM: Record<string, string> = { ek: '1', do: '2', teen: '3', char: '4', chaar: '4', paanch: '5', panch: '5', chhe: '6', saat: '7', aath: '8', nau: '9', das: '10', 'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4', 'पाँच': '5', 'पांच': '5' };
for (let i = 1; i <= 20; i++) FIT_NUM[String(i)] = String(i);
const SET_WORDS = /\b(set|laga|lagao|add|banao|bana|delete|hata|mita|rule|badlo|change)\b/i;

// Words that are NOT an app name even if they sit in front of "kholo / chalu karo".
const NOT_APP = /^(torch|flash ?light|alarm|timer|reminder|wifi|wi-fi|bluetooth|location|gps|hotspot|silent|mute|volume|brightness|portfolio|watchlist|plan|tasks?|mail|inbox|calendar|live|mic|wake ?word|kira|dashboard)$/i;

/** "approve kar do" / "reject" said by Boss himself (checked BEFORE any AI call, so the model can never approve its own request).
 *  Hindi, Hinglish and Devanagari phrasings all count ("हाँ भेज दो", "manzoor hai", "rehne do", "Kira approve kijiye"), but a bare "haan" / "nahi" / "ok" never does. */
export function approvalWord(raw: string): 'approve' | 'reject' | null {
  let s = cleanUtterance(raw.trim()).toLowerCase().replace(/[.!?,\u0964]+$/g, '').replace(/\s+/g, ' ');
  if (s.length > 40) return null;
  s = canonicalHinglish(romanizeCommands(s)).replace(/\s+/g, ' ').trim();
  const TAIL = '(?:\\s+(?:kar do|kardo|karo|kijiye|kar dijiye|dijiye|do|hai|hai ji|ji|please|plz))*';
  if (new RegExp(`^(?:(?:haan|ji|yes|yeah|yep|ok|okay|theek hai|bilkul|zaroor)\\s+)*(?:approve|approved|manzoor|manjoor|confirm|go ahead|do it|send it|kar do|kardo|kar dijiye|kar den|bhej do|bhejdo|bhej dijiye|bhej de|bhej den|chala do|chalu kar do|send kar do)${TAIL}$`).test(s)) return 'approve';
  if (new RegExp(`^(?:nahi|no)\\s+bhej(?:o|na)?${TAIL}$`).test(s)) return 'reject';
  if (new RegExp(`^(?:(?:nahi|no|nope)\\s+)*(?:reject|rejected|cancel|mat bhejo|mat bhej|mat karo|rehne do|rahne do|ruk jao|rok do|radd karo|radd kar do|don't send|dont send|do not send|skip)${TAIL}$`).test(s)) return 'reject';
  return null;
}

/** Voice text comes with wake words and politeness ("Kira, zara mera portfolio dikhao please"). Strip those and Devanagari digits so the strict patterns still match. Nothing else is changed. */
export function cleanUtterance(raw: string): string {
  let t = raw.replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/\s+/g, ' ').trim();
  // wake word with the usual voice-typing spellings (Kira / Kyra / Keira / Kiera / किरा / कीरा), after any "hey / hello / ok / हे / सुनो"
  t = t.replace(/^(?:(?:hey|hay|hei|hello|hallo|helo|hi|ok|okay|oye|arre|are|suno|sun|\u0939\u0947|\u0939\u0947\u0932\u094b|\u0939\u0948\u0932\u094b|\u0913\u0915\u0947|\u0905\u0930\u0947|\u0913\u090f|\u0938\u0941\u0928\u094b|\u0938\u0941\u0928)[\s,]+)*(?:kira|kiraa|kyra|keira|kiera|keera|kiira|kirra|kera|kiara|kiyara|kyara|\u0915\u093f\u092f\u093e\u0930\u093e|\u0915\u093f\u0930\u093e|\u0915\u0940\u0930\u093e|\u0915\u093f\u0930\u093e\u0902)(?:[\s,.:!-]+|$)/i, '');
  for (let i = 0; i < 3; i++) t = t.replace(/^(?:please|plz|pls|kindly|kripya|zara|jara|thoda|thodi|agar ho sake to|ho sake to|ek baar|mujhe|jaldi se|jaldi|\u0915\u0943\u092a\u092f\u093e|\u091c\u093c\u0930\u093e|\u091c\u0930\u093e|\u092a\u094d\u0932\u0940\u091c\u093c|\u092a\u094d\u0932\u0940\u091c)\s+/i, '');
  t = t.replace(/[\s.!?,\u0964]+$/u, '');
  for (let i = 0; i < 3; i++) t = t.replace(/\s+(?:please|plz|pls|kijiye|kijiyega|dijiye|dijiyega|sir|madam|bhaiya|didi|na|ji|yaar|boss|bhai|kira|\u0915\u093f\u0930\u093e|zara|jara|jaldi|\u091c\u0940|\u092f\u093e\u0930|\u0928\u093e|\u092c\u0949\u0938|\u092d\u093e\u0908|\u092a\u094d\u0932\u0940\u091c\u093c|\u092a\u094d\u0932\u0940\u091c)$/i, '').replace(/[\s.!?,\u0964]+$/u, '');
  return t;
}

// "task manager kya hota hai" is a question, not a task to save.
const QUESTION = /\?|\b(?:kya|kaise|kaun|kab|kyun|kyu|kahan|kitna|kitne|kitni|how|what|why|when|which|who)\b|\u0915\u094d\u092f\u093e|\u0915\u0948\u0938\u0947|\u0915\u094c\u0928|\u0915\u092c|\u0915\u094d\u092f\u094b\u0902|\u0915\u0939\u093e\u0901|\u0915\u093f\u0924\u0928\u093e/i;

/** One organizer entry said in a sentence. Only sentences that START with the clear word (kharcha / task / note / idea / diary / mood / habit) count, so ordinary chat is never swallowed. */
function quickWrite(t: string): Intent | null {
  const q = parseQuickEntry(t);
  if (!q) return null;
  const starts = (re: RegExp) => re.test(t);
  const ok =
    (q.kind === 'expense') ||
    (q.kind === 'task' && !QUESTION.test(t) && starts(/^(?:task|todo|to-do|\u091f\u093e\u0938\u094d\u0915)(?=[\s:-]|$)/i)) ||
    (q.kind === 'habit' && !/^(?:status|report|streak|stats?|list|show|dikhao|batao)$/i.test(q.name) && starts(/^(?:habit|aadat|\u0906\u0926\u0924)\s/i)) ||
    ((q.kind === 'note' || q.kind === 'idea') && !/\?|\b(?:tumhe|tum|tumhara|tumhari|aapko|aap|you|your)\b/i.test(t) && starts(/^(?:note|\u0928\u094b\u091f|idea|\u0906\u0907\u0921\u093f\u092f\u093e)(?=[\s:-]|$)/i)) ||
    (q.kind === 'journal' && starts(/^(?:diary|journal|\u0921\u093e\u092f\u0930\u0940|mood|\u092e\u0942\u0921)(?=[\s:-]|$)/i));
  return ok ? { kind: 'quick', text: t } : null;
}

const BRIEF_ALIAS: Record<string, string> = { morning: 'morning', subah: 'morning', open: 'open', close: 'close', night: 'night', raat: 'night', weekly: 'weekly', saptahik: 'weekly' };

// Not a stock: price/rate questions about these go to the AI (currency, crypto and web skills), not to /quote.
const NOT_STOCK = /^(?:dollar|dollars|usd|inr|euro|pound|yen|rupee|rupya|rupaya|sona|sone|chandi|gold|silver|petrol|diesel|cng|gas|crude|oil|bitcoin|btc|eth|ethereum|crypto|doodh|sabzi|aloo|pyaz|tamatar|share|shares|rate|sab|koi|kuch)$/;

/** Boss's sentence -> a plain-code shortcut, or null (then the AI agent answers).
 *  Pass 1 matches what he said as it is. Pass 2 matches it after Devanagari command words are put in Roman and Hinglish spellings are standardised
 *  ("मेरे टास्क दिखा दो", "mere tasks dikhaiye", "bhaav"). Pass 3 repairs one-letter slips in long command words ("portfoilo dikhoa").
 *  Only the READ shortcuts use passes 2 and 3; sentences that WRITE something (kharcha, task, note ...) must start with the clear word, and only that first word is spell-fixed. */
export function quickIntent(raw: string): Intent | null {
  const t = cleanUtterance(raw);
  if (!t || t.startsWith('/') || raw.trim().startsWith('/')) return null;
  { const w = t.length <= 300 ? quickWrite(canonLead(t)) : null; if (w) return w; }
  if (t.length > 90) return null;
  const direct = readShortcut(t);
  if (direct) return direct;
  const norm = normalizeForMatch(t);
  if (norm !== t) { const r = readShortcut(norm); if (r) return r; }
  const fixed = fixTypos(norm);
  return fixed !== norm ? readShortcut(fixed) : null;
}

function readShortcut(t: string): Intent | null {
  const s = t.toLowerCase();
  // v5.10: "holiday list update karo / internet se laao / tentative laga do": KIRA fetches NSE's list herself (holiday_sync), no typing of /holiday sync
  if (/\bholidays?\b|छुट्टी/i.test(t) && /\b(update|sync|refresh|fetch|laao|lao|laa do|laga|lagao|dhoondh\w*|dhundh\w*|download|check kar\w*|nikalo|mangao)\b|अपडेट/i.test(s) && !/\b(add|del|delete|hata\w*)\b/i.test(s))
    return { kind: 'tool', name: 'holiday_sync', args: { ...(/\b(tentative|andaaz\w*|andaz\w*)\b/i.test(s) ? { apply: 1 } : {}), ...(/\bforce\b/i.test(s) ? { force: 1 } : {}) } };
  const demo = /\b(demo|paper)\b/.test(s);
  if (/(\bportfolio\b|\bpositions?\b|पोर्टफोलियो|पोज़ीशन|पोजीशन)/i.test(t) && !SET_WORDS.test(s)) return { kind: 'cmd', text: demo ? '/portfolio demo' : '/portfolio' };
  if (/(aaj|आज).*(pnl|p&l|profit|loss|trades?|कमाई|मुनाफा|नुकसान)|today'?s (pnl|trades?|profit)/i.test(t)) return { kind: 'cmd', text: '/today' };
  if (/\bscalp|position ?stocks?/i.test(s)) return { kind: 'cmd', text: '/scalp' };
  if (/\bwatch ?list\b|वॉचलिस्ट/i.test(t) && !SET_WORDS.test(s)) return { kind: 'cmd', text: '/watchlist' };
  if (/\b(hot )?picks\b/i.test(s)) return { kind: 'cmd', text: '/picks' };
  if (/\bglobal (cues?|market)\b|ग्लोबल/i.test(t)) return { kind: 'cmd', text: '/global' };
  const sq = aliasStocks(s);
  const q = sq.match(/\b([a-z&-]{2,15})\s+(?:ka|ki)\s+(?:bhav|bhaav|price|quote)\b/) ?? sq.match(/\b(?:quote|bhav|bhaav|price)\s+(?:of\s+|ka\s+)?([a-z&-]{2,15})\b/);
  if (q && !NOT_STOCK.test(q[1]) && !/^(kya|ka|ki|aaj|abhi|mera|stock|shares?|batao|bata|dikhao|dikha|bolo|sunao|show|tell|me|is|the|hai|ho|do|de|kitna|kitni|for|of|now|today|live|current)$/.test(q[1])) return { kind: 'cmd', text: `/quote ${q[1].toUpperCase()}` };
  if (/\b(mere |my )?reminders?\b.*\b(dikhao|batao|list|show|kya)\b|\b(dikhao|batao|show)\b.*\breminders?\b/i.test(s)) return { kind: 'cmd', text: '/reminders' };
  // the content calendar is not the day plan
  if (/^(?:(?:mera|my)\s+)?(?:content\s+(?:plan|calendar)|video\s+(?:plan|calendar)|upload\s+(?:plan|schedule))(?:\s+(?:dikhao|batao|show|kya hai))?$/i.test(t)) return { kind: 'tool', name: 'studio_plan_list', args: {} };
  if (/\b(mera |aaj ka |my |today'?s )?(day )?plan\b.*(dikhao|batao|kya|show)|\b(dikhao|batao)\b.*\bplan\b/i.test(s)) return { kind: 'cmd', text: '/plan' };
  if (/\b(mere |my )?tasks?\b.*(dikhao|batao|list|show|kya)|\b(dikhao|batao|show)\b.*\btasks?\b/i.test(s)) return { kind: 'cmd', text: '/tasks' };
  if (/(main|mai|mein) kahan (hoon|hu|hun)|meri location|my location|where am i|मैं कहाँ हूँ|मै कहा हू/i.test(t)) return { kind: 'tool', name: 'my_location', args: {} };

  // Time and date (plain code; get_time is L0 and allowed on a locked phone)
  if (/^(?:abhi\s+)?(?:kitne\s+baje\s+(?:hain|hai|hue|huye)|time\s+kya\s+(?:hai|hua)|samay\s+kya\s+(?:hai|hua)|what\s+time\s+is\s+it(?:\s+now)?|what(?:'s|\s+is)\s+the\s+(?:current\s+)?time|current\s+time|tell\s+me\s+the\s+time|\u091f\u093e\u0907\u092e\s+\u0915\u094d\u092f\u093e\s+\u0939\u0948|(?:\u0905\u092d\u0940\s+)?\u0915\u093f\u0924\u0928\u0947\s+\u092c\u091c\u0947\s+(?:\u0939\u0948\u0902|\u0939\u0948))$/i.test(t)) return { kind: 'tool', name: 'get_time', args: {} };
  if (/^(?:aaj\s+(?:kya\s+)?(?:tareekh|tarikh|date|din)(?:\s+hai)?|aaj\s+kaun\s+sa\s+din\s+hai|aaj\s+ki\s+(?:tareekh|tarikh|date)(?:\s+kya\s+hai)?|today'?s\s+date|what(?:'s|\s+is)\s+(?:the\s+)?(?:today'?s\s+)?(?:date|day)(?:\s+today)?|what\s+day\s+is\s+it(?:\s+today)?|\u0906\u091c\s+(?:\u0915\u0940\s+)?(?:\u0924\u093e\u0930\u0940\u0916|\u0926\u093f\u0928)(?:\s+\u0915\u094d\u092f\u093e\s+\u0939\u0948)?|\u0906\u091c\s+\u0915\u094c\u0928\s+\u0938\u093e\s+\u0926\u093f\u0928\s+\u0939\u0948)$/i.test(t)) return { kind: 'tool', name: 'get_time', args: {} };

  // More "show me" shortcuts. All read-only commands that already exist; the private ones are lock-protected in agent.ts (LOCK_PRIVATE).
  const SHOW = '(?:dikhao|batao|show|dekhao|list|sunao|\u0926\u093f\u0916\u093e\u0913|\u092c\u0924\u093e\u0913)';
  const showOf = (noun: string) => new RegExp(`^(?:(?:mere|mera|meri|my)\\s+)?(?:${noun})(?:\\s+${SHOW})?$|^${SHOW}\\s+(?:(?:mere|mera|meri|my)\\s+)?(?:${noun})$`, 'i');
  if (showOf('notes|\u0928\u094b\u091f\u094d\u0938').test(t)) return { kind: 'cmd', text: '/notes' };
  if (showOf('habits|aadatein|\u0906\u0926\u0924\u0947\u0902').test(t) || /^habit\s+status$/i.test(t)) return { kind: 'cmd', text: '/habits' };
  if (showOf('goals|lakshya|\u0932\u0915\u094d\u0937\u094d\u092f').test(t)) return { kind: 'cmd', text: '/goals' };
  if (showOf('alerts?').test(t)) return { kind: 'cmd', text: '/alerts' };
  if (showOf('rules').test(t)) return { kind: 'cmd', text: '/rules' };
  if (new RegExp(`^(?:(?:mera|mere|aaj ka|is mahine ka)\\s+)?(?:kharcha|kharch|spending|expenses?)\\s+(?:kitna\\s+(?:hua|hai|raha)|${SHOW}|kya\\s+hua)$|^kitna\\s+(?:kharcha|kharch)\\s+(?:hua|hai|raha)(?:\\s+(?:aaj|is mahine))?$|^${SHOW}\\s+(?:(?:mera|mere)\\s+)?(?:kharcha|kharch|spending)$`, 'i').test(t)) return { kind: 'cmd', text: '/spent' };
  if (/^(?:system |kira )?status(?: check)?$|^sab (?:theek|thik) hai$/i.test(t)) return { kind: 'cmd', text: '/status' };
  { const b = t.match(/^(?:(?:mera|aaj ka)\s+)?(morning|subah|open|close|night|raat|weekly|saptahik)\s+(?:ka\s+)?(?:brief|briefing)(?:\s+(?:do|dikhao|batao|sunao|show))?$/i) ?? t.match(/^(?:brief|briefing)\s+(morning|open|close|night|weekly)$/i);
    if (b) return { kind: 'cmd', text: `/brief ${BRIEF_ALIAS[b[1].toLowerCase()]}` }; }

  // Fitness (Phase 16): strict patterns only, so "water 2 L" and other life-organizer phrases keep going to the Life agent. Plain code, no AI.
  if (/(?:aaj|आज).*(?:workout|kasrat|वर्कआउट|कसरत|व्यायाम)|(?:workout|kasrat|वर्कआउट|कसरत)\s+(?:kya|batao|dikhao)|^(?:mera |my |today'?s )?workout$/i.test(t) && !SET_WORDS.test(s)) return { kind: 'cmd', text: '/workout' };
  if (/(?:aaj|आज).*(?:diet|meals?|khana plan|खाना|डाइट)|(?:meal|diet) plan\b|^meals?$/i.test(t) && !SET_WORDS.test(s) && !/kharcha|spent|खर्च/i.test(s)) return { kind: 'cmd', text: '/meals' };
  if (/(?:aaj ka |mera |my |today'?s )?fitness(?: plan| status)?(?:\s+(?:kya|batao|dikhao|show))?$|फ़िटनेस|फिटनेस/i.test(t) && !SET_WORDS.test(s)) return { kind: 'cmd', text: '/fit' };
  { const n = FIT_NUM[(s.match(/^(\d{1,2}|ek|do|teen|char|chaar|paanch|panch|chhe|saat|aath|nau|das|एक|दो|तीन|चार|पाँच|पांच)\s*(?:glass|gilas|गिलास)\s*(?:paani|pani|water|पानी)(?:\s*(?:piya|pi liya|pee|पिया|पी लिया))?$/)?.[1]) ?? ''];
    if (n) return { kind: 'cmd', text: `/water ${n}` };
    if (/^(?:paani|pani|water|पानी)\s*(?:piya|pi liya|pee liya|पिया|पी लिया)$|^ek glass (?:paani|pani|water) piya$/i.test(s)) return { kind: 'cmd', text: '/water 1' }; }
  { const w = s.match(/^(?:mera |my |aaj ka |aaj )?(?:weight|vajan|wazan|वज़न|वजन)\s*(?:aaj\s*)?(\d{2,3}(?:[.,]\d)?)\s*(?:kg|kilo)?(?:\s*(?:hai|h|ho gaya))?$/i);
    if (w) return { kind: 'cmd', text: `/weight ${w[1].replace(',', '.')}` }; }

  // YouTube (v5.2): strict read-only shortcuts, plain code
  if (/^(?:mere |my |meri )?(?:youtube|yt|channel)(?: channel)?(?: ke| ka| ki)?\s+(?:analytics|growth|report|performance)(?:\s+(?:dikhao|batao|show|kya hai|do))?$|^(?:youtube|channel)\s+(?:kaisa|kaise)\s+chal\s+(?:raha|rahi)\s+hai$/i.test(t)) return { kind: 'tool', name: 'youtube_analytics', args: {} };
  if (/^(?:mere |my |meri )?(?:youtube|yt|channel)(?: channel)?(?: ke| ka| ki)?\s+(?:stats?|subscribers?|haal|numbers)(?:\s+(?:dikhao|batao|show|kya hai|do))?$/i.test(t)) return { kind: 'tool', name: 'youtube_stats', args: {} };

  // v5.6 YouTube voice shortcuts: plain code, no AI call (a second instead of several). Strict patterns only; every one is a read.
  const YT = '(?:(?:mere|mera|meri|my)\\s+)?(?:(?:youtube|yt|channel)\\s+)?(?:(?:ke|ka|ki|par|pe|mein|me)\\s+)?';
  if (new RegExp(`^${YT}(?:subscribers?|subs)(?:\\s+(?:kitne|kitni|count|number|total))?(?:\\s+(?:hain|hai|hue|ho gaye|ho gaya|kya hain))?$|^kitne\\s+(?:youtube\\s+)?(?:subscribers?|subs)\\s+(?:hain|hai|hue|ho gaye)$|^how many (?:youtube )?subscribers(?: do i have| have i got)?$`, 'i').test(t)) return { kind: 'tool', name: 'youtube_stats', args: {} };
  if (/^(?:(?:meri|my)\s+)?(?:latest|last|nayi|newest|new)\s+(?:youtube\s+)?video(?:\s+(?:kaisi|kaisa)\s+chal\s+(?:rahi|raha)\s+hai|\s+ke\s+views|\s+ka\s+haal|\s+stats?|\s+performance)?$/i.test(t)) return { kind: 'tool', name: 'youtube_stats', args: {} };
  if (new RegExp(`^${YT}(?:videos?|uploads?)(?:\\s+(?:dikhao|batao|show|list|ki list|kaun si hain))?$|^(?:dikhao|batao|show|list)\\s+${YT}(?:videos?|uploads?)$`, 'i').test(t)) return { kind: 'tool', name: 'youtube_videos', args: {} };
  if (new RegExp(`^${YT}(?:(?:naye|new|latest|recent)\\s+)?comments?(?:\\s+(?:dikhao|batao|show|padho|sunao|kya hain|aaye hain))?$|^(?:dikhao|batao|show|padho)\\s+${YT}(?:(?:naye|new|latest)\\s+)?comments?$`, 'i').test(t)) return { kind: 'tool', name: 'youtube_comments', args: {} };
  if (new RegExp(`^${YT}playlists?(?:\\s+(?:dikhao|batao|show|list))?$|^(?:dikhao|batao|show|list)\\s+${YT}playlists?$`, 'i').test(t)) return { kind: 'tool', name: 'youtube_playlists', args: {} };
  if (/^(?:comments?\s+(?:ka\s+)?(?:mood|haal|summary)|comments?\s+mein\s+log\s+kya\s+keh\s+rahe\s+hain|log\s+comments?\s+mein\s+kya\s+keh\s+rahe\s+hain)$/i.test(t)) return { kind: 'tool', name: 'studio_mood', args: {} };
  if (/^(?:(?:mere|my)\s+)?(?:youtube\s+|yt\s+)?channel\s+(?:ka\s+)?audit(?:\s+(?:karo|kar do|do|chalao|batao))?$/i.test(t)) return { kind: 'tool', name: 'studio_channel_audit', args: {} };

  // v5.4 YouTube Idea Lab: strict shortcuts for today's idea with the full production brief, and for a fresh research round
  if (/^(?:aaj ka|today'?s|naya|new)\s+(?:youtube\s+|video\s+)?(?:video\s+)?idea(?:\s+(?:do|batao|dikhao|chahiye|bhejo))?$/i.test(t)) return { kind: 'tool', name: 'studio_idea_brief', args: {} };
  if (/^(?:idea|ideas)\s+(?:research|lab)(?:\s+(?:karo|chalao|do))?$|^(?:naye|new)\s+(?:video\s+)?ideas?\s+(?:research\s+)?(?:karo|do|batao|dhundo)$/i.test(t)) return { kind: 'tool', name: 'studio_idea_lab', args: {} };

  // Navigation: "navigate to Hazratganj", "Hazratganj ka rasta"
  const nav = t.match(/^(?:navigate|directions?)\s+(?:to\s+)?(.{2,80})$/i) ?? t.match(/^(.{2,80}?)\s+ka\s+rasta(?:\s+(?:dikhao|batao|chalu karo))?$/i);
  if (nav) return { kind: 'tool', name: 'phone_maps', args: { query: nav[1].trim(), navigate: 'yes' } };
  // Open an app: "open whatsapp", "youtube kholo", "व्हाट्सएप खोलो"
  const app = t.match(/^(?:open|launch)\s+([\p{L}\p{M}0-9 .&+-]{2,30})$/iu)
    ?? t.match(/^([\p{L}\p{M}0-9 .&+-]{2,30}?)\s+(?:kholo|khol do|khol de|kholna|chalu karo|chalu kar do|open karo|open kar do|खोलो|खोल दो|चालू करो)$/iu);
  if (app && !NOT_APP.test(app[1].trim()) && !NOT_APP.test(normalizeForMatch(app[1].trim()))) return { kind: 'tool', name: 'phone_open_app', args: { name: canonicalApp(app[1].trim()) } };
  return null;
}
