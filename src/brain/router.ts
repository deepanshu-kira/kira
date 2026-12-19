import { AGENT_SKILLS, SHARED_SKILLS, skillTools } from '../skills/index.ts';
import { GENERAL_LIFE_TOOLS, lifeToolNames } from '../tools/life.ts';
import { GENERAL_FIT_TOOLS, fitToolNames } from '../tools/fitness.ts';
import { fixTypos, normalizeForMatch } from '../lib/lang.ts';
import { ytProNames } from '../tools/ytpro.ts';
import { ytLabNames } from '../tools/ytlab.ts';

export const AGENTS = ['general', 'mail', 'stock', 'tube', 'phone', 'scout', 'life'] as const;
export type Agent = (typeof AGENTS)[number];

// Plain keyword router: no AI call is spent on routing (saves free-tier quota). Ties go to the earlier agent in this list.
const PATTERNS: [Exclude<Agent, 'general'>, RegExp][] = [
  ['stock', /\b(stock|nifty|banknifty|sensex|portfolio|watchlist|rule|alert|market|bhav|bhaav|price|trade|position|shares|ipo|dividend|demat|intraday|stoploss|ltp|nse|bse|mutual funds?)s?\b|शेयर|बाज़ार|बाजार|भाव|पोर्टफोलियो|निफ्टी|सेंसेक्स|वॉचलिस्ट|वाचलिस्ट|आईपीओ|डिविडेंड|डीमैट|इंट्राडे|म्यूचुअल फंड/i],
  ['life', /\b(tasks?|to-?dos?|habits?|streaks?|expenses?|kharcha|kharche|kharch|spend|spent|spending|budget|udhaa?r|journal|diary|mood|birthdays?|janamdin|bookmarks?|read ?later|goals?|flashcards?|snooze|recurring|grocery|shopping|water|sleep|weight|notes?|bill|idea ?box|pomodoro|pomo|focus timer|din pehle|plan my day|(?:day|din|aaj ka|kal ka) plan|lists?|workouts?|exercises?|kasrat|vyayam|gym|calor(?:y|ies)|kcal|diet|protein|fitness|waist|kamar|vajan|paise|paisa|neend|kharcha|aadat)\b|टास्क|आदत|खर्च|ख़र्च|डायरी|जन्मदिन|उधार|बजट|लक्ष्य|लिस्ट|सूची|मूड|वर्कआउट|कसरत|व्यायाम|कैलोरी|प्रोटीन|फ़िटनेस|फिटनेस|वज़न|वजन|पैसे|पैसा|नींद|हिसाब/i],
  ['mail', /\b(mail|e-?mail|gmail|inbox|unread|calendar|meeting|event|appointment|schedule)s?\b|मेल|ईमेल|कैलेंडर|मीटिंग|अपॉइंटमेंट|अनरीड/i],
  ['tube', /\b(youtube|instagram|insta|channel|video|comment|subscriber|views?|script|content|idea|thumbnail|short|upload|caption|tag|title|reel|seo|analytics|playlist|keyword|ctr|retention|subscribe|watch ?time|monetiz\w*|trending|rank\w*|hashtag|description|publish|schedule)s?\b|यूट्यूब|वीडियो|चैनल|कमेंट|सब्सक्राइबर/i],
  ['phone', /\b(alarm|timer|torch|flashlight|dial|call|sms|text message|whatsapp|watsapp|open app)\b|अलार्म|टाइमर|टॉर्च|कॉल|एसएमएस|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप|फोन करो/i],
  ['scout', /\b(research|compare|analyse|analyze|summarise|summarize|deep dive|vs\b|versus)\b/i],
  ['scout', /\b(google|internet|latest|dhundh\w*|dhoondh\w*|dhoond\w*|pata kar\w*|net pe|net se|web par|web pe)\b|गूगल|इंटरनेट|ढूंढ\w*|पता कर\w*/i],
  ['scout', /\b(news|khabar|khabr|khabren|search|research|article|summari[sz]e)\b|https?:\/\/|खबर|ख़बर|खबरें|समाचार|न्यूज़|न्यूज|सर्च/i],
];

function bestAgent(text: string): Agent {
  let best: Agent = 'general', bestScore = 0;
  for (const [agent, re] of PATTERNS) {
    const hits = text.match(new RegExp(re.source, `${re.flags.replace('g', '')}g`))?.length ?? 0;
    if (hits > bestScore) { best = agent; bestScore = hits; }
  }
  return best;
}

// Short replies that only make sense after the previous message: "aur uska target?", "kitna?", "haan wahi".
const FOLLOW_UP = /^(?:aur|phir|fir|and|also|then|wahi|wohi|woh|vo|uska|uski|uske|iska|iski|iske|isme|usme|us |is |what about|how about|kitna|kitni|kitne|kab|kyun|kyu|why|how|और|फिर|वही|उसका|उसकी|उसके|इसका|इसकी|इसके|कितना|कितनी|कब|क्यों)/i;

/** Plain keyword router. A short follow-up with no keyword of its own ("aur uska target?") stays with the specialist that handled the message just before it (prev). */
export function routeAgent(text: string, prev?: string | null): Agent {
  let own = bestAgent(text);
  if (own === 'general') {
    // Hinglish has no fixed spelling and voice typing slips: try again with standard spellings, then with one-letter slips repaired
    const norm = normalizeForMatch(text);
    if (norm !== text) own = bestAgent(norm);
    if (own === 'general') { const fixed = fixTypos(norm); if (fixed !== norm) own = bestAgent(fixed); }
  }
  if (own !== 'general' || !prev) return own;
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (t.length > 60 || words > 8 || !(words <= 3 || FOLLOW_UP.test(t))) return own;
  return bestAgent(prev);
}

const CORE = ['get_time', 'search_memory', 'doc_search', 'save_note', 'set_reminder', 'list_reminders', 'health_report', 'run_command', 'my_location', 'web_ask'];
// v5.0: reaching people is one family. The mail, phone and general specialists all see it, so "mail padh ke Rahul ko WhatsApp kar do" works in ONE turn.
// Every one of these is L2: the exact text shows up in the chat with Approve / Reject (or runs at once only if Boss turned Autopilot on). Scout, tube, stock and life never get them.
// v5.17 Instagram tools (kept as plain names here so this file never imports the tool module: that import loops back through telegram.ts). test/v5_17_instagram.test.ts checks it matches src/tools/instagram.ts.
export const IG_TOOL_NAMES = ['instagram_stats', 'instagram_comments', 'instagram_caption', 'instagram_post', 'instagram_reply', 'instagram_comment_hide'];
const COMMS = ['mail_find_contact', 'mail_send', 'mail_send_reply', 'phone_call', 'phone_dial', 'phone_sms_send', 'phone_sms', 'phone_wa_send', 'phone_wa_new', 'wa_reply', 'wa_allow'];
const TOOLS: Record<Agent, string[]> = {
  general: [...CORE, 'web_learn', 'holiday_sync', 'team_ask', 'phone_open_app', 'phone_maps', 'phone_alarm', 'phone_timer', 'phone_torch', 'forget_fact', 'automation_add', 'automation_list', 'automation_delete', 'mail_unread', 'mail_read', 'calendar_today', 'calendar_week', 'calendar_create', 'youtube_stats', 'youtube_videos', 'youtube_channel_info', 'youtube_analytics', 'youtube_video_info', 'youtube_analyze_video', 'instagram_stats', 'instagram_comments', 'instagram_caption', 'studio_seo_audit', 'studio_channel_audit', ...COMMS, ...GENERAL_LIFE_TOOLS, ...GENERAL_FIT_TOOLS, ...skillTools.map((t) => t.name)],
  mail: [...CORE, ...SHARED_SKILLS, 'mail_unread', 'mail_read', 'calendar_today', 'calendar_week', 'calendar_create', ...COMMS],
  stock: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.stock, 'holiday_sync', 'stock_hot_picks', 'stock_watchlist', 'stock_alerts', 'stock_quote', 'stock_global_cues', 'stock_demo_positions', 'list_rules', 'add_rule', 'delete_rule'],
  tube: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.tube, 'youtube_stats', 'youtube_comments', 'youtube_reply', 'youtube_videos', 'youtube_upload', 'youtube_update', 'studio_metadata', 'studio_ideas', 'studio_script', 'studio_mood', 'studio_plan_add', 'studio_plan_list', ...ytProNames, ...ytLabNames, ...IG_TOOL_NAMES],
  phone: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.phone, 'phone_alarm', 'phone_timer', 'phone_torch', 'phone_open_app', 'phone_maps', ...COMMS, 'mail_unread', 'mail_read'],
  scout: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.scout, 'news_search', 'read_url'],
  life: [...CORE, 'reminder_snooze', ...SHARED_SKILLS, ...AGENT_SKILLS.life, ...lifeToolNames, ...fitToolNames],
};

/** The only tools this specialist can see or call. A mail agent has no phone tools; the scout (which reads the open web) has nothing that sends or changes anything. */
export const agentTools = (a: Agent): ReadonlySet<string> => new Set(TOOLS[a]);
export const allAgentToolNames = (): string[] => [...new Set(Object.values(TOOLS).flat())];
