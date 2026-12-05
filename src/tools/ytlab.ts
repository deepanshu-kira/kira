import type { Tool } from './registry.ts';
import { ToolRefusal } from './errors.ts';
import { formatBank, ideaOfTheDay, loadBank, loadBossNiche, makeBrief, formatBrief, researchIdeas, savedBrief, pickIdea, setBossNiche } from '../ai/ytlab.ts';

// v5.4 YouTube Idea Lab. Both tools are L1 drafts: nothing is posted to the channel, they only write ideas and production briefs.
export const ytLabTools: Tool[] = [
  {
    name: 'studio_idea_lab', level: 'L1',
    description: "Research Boss's channel and its niche now (his videos, what works, what people really search on YouTube) and add fresh unique Shorts + long-video ideas to the idea bank. Optional focus topic. Use for 'naye idea do', 'idea research karo'. Draft only.",
    schema: { focus: { type: 'string', maxLen: 80 }, show_bank: { type: 'string', maxLen: 4 } },
    run: async (env, a) => {
      if (String(a.show_bank ?? '').toLowerCase() === 'yes') return 'Idea bank:\n' + formatBank(await loadBank(env));
      const r = await researchIdeas(env, { focus: String(a.focus ?? '') });
      return `Niche: ${r.niche || '?'}${r.inactive ? ' | channel purana/inactive hai, isliye ideas dusre creators ke abhi ke winning videos aur YouTube search se bane' : ''}${r.winners ? ` (${r.winners} winning videos dekhe)` : ''}\nNaye ideas:\n${formatBank(r.ideas)}\n\nKisi ka poora brief chahiye to bolo: "idea 2 ka brief" ya "aaj ka idea".`;
    },
  },
  {
    name: 'studio_niche_set', level: 'L1',
    description: "Save Boss's niche in his own words (used for all idea research instead of guessing from his old channel). Use when Boss says 'meri niche X hai', 'mai X pe video banata hu', 'mujhe X pe channel chalana hai'. Empty niche = show the saved one. Also clears the unsent ideas made for the old niche.",
    schema: { niche: { type: 'string', maxLen: 100 }, audience: { type: 'string', maxLen: 160 }, language: { type: 'string', maxLen: 30 }, note: { type: 'string', maxLen: 300 } },
    run: async (env, a) => {
      if (!String(a.niche ?? '').trim()) { const n = await loadBossNiche(env); return n ? `Teri niche: ${n.niche}${n.audience ? ` | audience: ${n.audience}` : ''}${n.language ? ` | bhasha: ${n.language}` : ''}${n.note ? ` | note: ${n.note}` : ''}` : 'Abhi niche set nahi hai. Bolo: "meri niche Hindi tech tips hai".'; }
      const n = await setBossNiche(env, a as any);
      return `Niche save: ${n.niche}. Purane bank ke ideas hata diye. Aaj raat ki research isi par hogi; abhi chahiye to bolo "naye ideas research karo".`;
    },
  },
  {
    name: 'studio_idea_brief', level: 'L1',
    description: "Full production brief for ONE video idea so another AI tool can make it: master visual style, scene-by-scene voice-over + AI video prompts + on-screen text, music, thumbnail prompt, title, description, tags, hashtags, pinned comment, upload tips. 'idea' = idea number or id from the idea bank, empty = today's next idea, or free text for Boss's own idea. kind = short or long. Use for 'aaj ka idea', 'idea 2 ka brief', 'is topic pe video ka poora plan'. Draft only.",
    schema: { idea: { type: 'string', maxLen: 200 }, kind: { type: 'string', maxLen: 6 }, note: { type: 'string', maxLen: 300 } },
    run: async (env, a) => {
      const want = String(a.idea ?? '').trim(), kind = String(a.kind ?? '');
      if (/^#?[a-z0-9]{3,6}$/i.test(want)) { const old = await savedBrief(env, want.replace(/^#/, '').toLowerCase()); if (old) return old; }
      const bank = await loadBank(env);
      const isRef = !want || /^#?\d{1,2}$/.test(want) || bank.some((b) => b.id === want.toLowerCase().replace(/^#/, ''));
      if (isRef) {
        if (want && !pickIdea(bank, want, kind)) throw new ToolRefusal('Ye idea number bank mein nahi hai. Pehle "idea bank dikhao" bolo.');
        return (await ideaOfTheDay(env, { want, kind })).text;
      }
      const short = kind.toLowerCase().startsWith('s');
      const idea = { kind: short ? 'short' as const : 'long' as const, title: want.slice(0, 100), hook: '', angle: '', keyword: want.slice(0, 60) };
      return formatBrief(await makeBrief(env, idea, String(a.note ?? '')), idea);
    },
  },
];
export const ytLabNames = ytLabTools.map((t) => t.name);
