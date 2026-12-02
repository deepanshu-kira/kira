import { skillTools } from '../skills/index.ts';

export const AGENTS = ['general', 'mail', 'stock', 'tube', 'phone', 'scout'] as const;
export type Agent = (typeof AGENTS)[number];

// Plain keyword router: no AI call is spent on routing (saves free-tier quota). Ties go to the earlier agent in this list.
const PATTERNS: [Exclude<Agent, 'general'>, RegExp][] = [
  ['stock', /\b(stock|nifty|sensex|portfolio|watchlist|rule|alert|market|bhav|bhaav|price|trade|position)s?\b|शेयर|बाज़ार|भाव/i],
  ['mail', /\b(mail|e-?mail|gmail|inbox|calendar|meeting|event|appointment|schedule)s?\b|मेल|कैलेंडर/i],
  ['tube', /\b(youtube|channel|video|comment|subscriber|views?|script|content|idea|thumbnail)s?\b|वीडियो|चैनल|कमेंट/i],
  ['phone', /\b(alarm|timer|torch|flashlight|dial|call|sms|text message|whatsapp|open app)\b|अलार्म|टॉर्च/i],
  ['scout', /\b(news|khabar|khabr|search|research|article|summari[sz]e)\b|https?:\/\/|खबर|ख़बर/i],
];

export function routeAgent(text: string): Agent {
  let best: Agent = 'general', bestScore = 0;
  for (const [agent, re] of PATTERNS) {
    const hits = text.match(new RegExp(re.source, `${re.flags.replace('g', '')}g`))?.length ?? 0;
    if (hits > bestScore) { best = agent; bestScore = hits; }
  }
  return best;
}

const CORE = ['get_time', 'search_memory', 'save_note', 'set_reminder', 'list_reminders', 'health_report'];
const TOOLS: Record<Agent, string[]> = {
  general: [...CORE, 'forget_fact', 'automation_add', 'automation_list', 'automation_delete', ...skillTools.map((t) => t.name)],
  mail: [...CORE, 'mail_unread', 'mail_read', 'mail_send_reply', 'calendar_today', 'calendar_week', 'calendar_create'],
  stock: [...CORE, 'stock_hot_picks', 'stock_watchlist', 'stock_alerts', 'stock_quote', 'stock_global_cues', 'stock_demo_positions', 'list_rules', 'add_rule', 'delete_rule'],
  tube: [...CORE, 'youtube_stats', 'youtube_comments', 'youtube_reply', 'studio_ideas', 'studio_script', 'studio_mood', 'studio_plan_add', 'studio_plan_list'],
  phone: [...CORE, 'phone_alarm', 'phone_timer', 'phone_torch', 'phone_open_app', 'phone_dial', 'phone_sms', 'phone_wa_new', 'wa_reply'],
  scout: [...CORE, 'news_search', 'read_url'],
};

/** The only tools this specialist can see or call. A mail agent has no phone tools; the scout (which reads the open web) has nothing that sends or changes anything. */
export const agentTools = (a: Agent): ReadonlySet<string> => new Set(TOOLS[a]);
export const allAgentToolNames = (): string[] => [...new Set(Object.values(TOOLS).flat())];
