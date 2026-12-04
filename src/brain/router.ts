import { AGENT_SKILLS, SHARED_SKILLS, skillTools } from '../skills/index.ts';
import { GENERAL_LIFE_TOOLS, lifeToolNames } from '../tools/life.ts';
import { GENERAL_FIT_TOOLS, fitToolNames } from '../tools/fitness.ts';

export const AGENTS = ['general', 'mail', 'stock', 'tube', 'phone', 'scout', 'life'] as const;
export type Agent = (typeof AGENTS)[number];

// Plain keyword router: no AI call is spent on routing (saves free-tier quota). Ties go to the earlier agent in this list.
const PATTERNS: [Exclude<Agent, 'general'>, RegExp][] = [
  ['stock', /\b(stock|nifty|sensex|portfolio|watchlist|rule|alert|market|bhav|bhaav|price|trade|position)s?\b|शेयर|बाज़ार|बाजार|भाव|पोर्टफोलियो|निफ्टी|सेंसेक्स/i],
  ['life', /\b(tasks?|to-?dos?|habits?|streaks?|expenses?|kharcha|kharche|kharch|spend|spent|spending|budget|udhaa?r|journal|diary|mood|birthdays?|janamdin|bookmarks?|read ?later|goals?|flashcards?|snooze|recurring|grocery|shopping|water|sleep|weight|notes?|bill|idea ?box|pomodoro|pomo|focus timer|din pehle|plan my day|(?:day|din|aaj ka|kal ka) plan|lists?|workouts?|exercises?|kasrat|vyayam|gym|calor(?:y|ies)|kcal|diet|protein|fitness|waist|kamar|vajan)\b|टास्क|आदत|खर्च|ख़र्च|डायरी|जन्मदिन|उधार|बजट|लक्ष्य|लिस्ट|सूची|मूड|वर्कआउट|कसरत|व्यायाम|कैलोरी|प्रोटीन|फ़िटनेस|फिटनेस|वज़न|वजन/i],
  ['mail', /\b(mail|e-?mail|gmail|inbox|calendar|meeting|event|appointment|schedule)s?\b|मेल|ईमेल|कैलेंडर|मीटिंग|अपॉइंटमेंट/i],
  ['tube', /\b(youtube|channel|video|comment|subscriber|views?|script|content|idea|thumbnail|short|upload|caption|tag|title|reel)s?\b|यूट्यूब|वीडियो|चैनल|कमेंट|सब्सक्राइबर/i],
  ['phone', /\b(alarm|timer|torch|flashlight|dial|call|sms|text message|whatsapp|open app)\b|अलार्म|टाइमर|टॉर्च|कॉल|एसएमएस|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप/i],
  ['scout', /\b(news|khabar|khabr|search|research|article|summari[sz]e)\b|https?:\/\/|खबर|ख़बर|समाचार|न्यूज़|न्यूज|सर्च/i],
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
  const own = bestAgent(text);
  if (own !== 'general' || !prev) return own;
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (t.length > 60 || words > 8 || !(words <= 3 || FOLLOW_UP.test(t))) return own;
  return bestAgent(prev);
}

const CORE = ['get_time', 'search_memory', 'save_note', 'set_reminder', 'list_reminders', 'health_report', 'run_command', 'my_location'];
const TOOLS: Record<Agent, string[]> = {
  general: [...CORE, 'team_ask', 'phone_open_app', 'phone_maps', 'forget_fact', 'automation_add', 'automation_list', 'automation_delete', ...GENERAL_LIFE_TOOLS, ...GENERAL_FIT_TOOLS, ...skillTools.map((t) => t.name)],
  mail: [...CORE, ...SHARED_SKILLS, 'mail_unread', 'mail_read', 'mail_send_reply', 'calendar_today', 'calendar_week', 'calendar_create'],
  stock: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.stock, 'stock_hot_picks', 'stock_watchlist', 'stock_alerts', 'stock_quote', 'stock_global_cues', 'stock_demo_positions', 'list_rules', 'add_rule', 'delete_rule'],
  tube: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.tube, 'youtube_stats', 'youtube_comments', 'youtube_reply', 'youtube_videos', 'youtube_upload', 'youtube_update', 'studio_metadata', 'studio_ideas', 'studio_script', 'studio_mood', 'studio_plan_add', 'studio_plan_list'],
  phone: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.phone, 'phone_alarm', 'phone_timer', 'phone_torch', 'phone_open_app', 'phone_maps', 'phone_dial', 'phone_sms', 'phone_wa_new', 'wa_reply'],
  scout: [...CORE, ...SHARED_SKILLS, ...AGENT_SKILLS.scout, 'news_search', 'read_url'],
  life: [...CORE, 'reminder_snooze', ...SHARED_SKILLS, ...AGENT_SKILLS.life, ...lifeToolNames, ...fitToolNames],
};

/** The only tools this specialist can see or call. A mail agent has no phone tools; the scout (which reads the open web) has nothing that sends or changes anything. */
export const agentTools = (a: Agent): ReadonlySet<string> => new Set(TOOLS[a]);
export const allAgentToolNames = (): string[] => [...new Set(Object.values(TOOLS).flat())];
