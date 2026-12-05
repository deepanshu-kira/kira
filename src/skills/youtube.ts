import type { Tool } from '../tools/registry.ts';
import { cleanMeta } from '../google/youtube.ts';

// YouTube helper skills (Phase 12). Pure code, no network, no AI call: they only check or format text. Uploading itself is the L2 tool youtube_upload.

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'for', 'to', 'and', 'or', 'is', 'are', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'par', 'aur', 'hai', 'hain', 'ye', 'yeh', 'wo', 'vo', 'kya', 'kaise', 'kyu', 'kyun', 'how', 'to', 'with', 'by', 'my', 'new']);
const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));

export const ytTags: Tool = {
  name: 'skill_yt_tags', level: 'L0',
  description: 'Make a clean YouTube tag list from a topic (and optional extra keywords). Keeps total under YouTube\'s 500 character limit. Use before youtube_upload.',
  schema: { topic: { type: 'string', required: true, maxLen: 200 }, extra: { type: 'string', maxLen: 200 } },
  run: async (_e, a) => {
    const w = words(`${a.topic} ${a.extra ?? ''}`);
    const list: string[] = [String(a.topic).toLowerCase().slice(0, 30)];
    for (let i = 0; i < w.length; i++) { list.push(w[i]); if (i + 1 < w.length) list.push(`${w[i]} ${w[i + 1]}`); }
    list.push('hindi', 'india', 'shorts');
    const m = cleanMeta({ title: 'x', tags: list });
    return m.tags.length ? `Tags (${m.tags.join(',').length}/500 akshar):\n${m.tags.join(', ')}` : 'Topic se tags nahi ban paye, thoda lamba likho.';
  },
};

export const ytHashtags: Tool = {
  name: 'skill_yt_hashtags', level: 'L0',
  description: 'Make 3 to 5 hashtags for a YouTube video or Short caption. YouTube shows the first 3 above the title and ignores a post with more than 15.',
  schema: { topic: { type: 'string', required: true, maxLen: 200 }, short: { type: 'number' } },
  run: async (_e, a) => {
    const w = [...new Set(words(String(a.topic)))].slice(0, 4).map((x) => '#' + x.replace(/\s+/g, ''));
    if (Number(a.short) === 1 && !w.includes('#shorts')) w.unshift('#Shorts');
    return w.length ? w.slice(0, 5).join(' ') : '#india';
  },
};

export const ytCheck: Tool = {
  name: 'skill_yt_check', level: 'L0',
  description: 'Check a YouTube title, caption and tags against YouTube limits before upload (title 100 chars, caption 5000 bytes, tags 500 chars, hashtags max 15) and give quick fixes.',
  schema: { title: { type: 'string', required: true, maxLen: 300 }, description: { type: 'string', maxLen: 6000 }, tags: { type: 'string', maxLen: 800 }, kind: { type: 'string', maxLen: 6 } },
  run: async (_e, a) => {
    const title = String(a.title).trim(), desc = String(a.description ?? '');
    const m = cleanMeta(a);
    const out: string[] = [];
    out.push(`Title ${title.length}/100${title.length > 100 ? ' (kat jaayega)' : title.length < 25 ? ' (thoda chhota, keyword jodo)' : title.length <= 70 ? ' (mobile par poora dikhega)' : ' (70 se upar, mobile par kat sakta hai)'}`);
    out.push(`Caption ${new TextEncoder().encode(desc).length}/5000 bytes${desc.trim() ? '' : ' (khali: 2-3 line aur hashtags likho)'}`);
    out.push(`Tags ${m.tags.length} (${m.tags.join(',').length}/500 akshar)${m.tags.length ? '' : ' - koi tag nahi'}`);
    const hc = (desc.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
    if (hc > 15) out.push('Hashtag 15 se zyada hain: YouTube sab ignore kar dega.');
    if (/[<>]/.test(title + desc)) out.push('< ya > hata diye jaayenge.');
    if (m.short && !/#shorts/i.test(title + desc)) out.push('Short hai to #Shorts jodo.');
    if (m.short) out.push('Short ke liye video vertical (9:16) aur 3 minute ya kam honi chahiye.');
    return out.join('\n');
  },
};

export const ytChapters: Tool = {
  name: 'skill_yt_chapters', level: 'L0',
  description: 'Check a YouTube chapter list (lines like "0:00 Intro"). Chapters need: first at 0:00, at least 3, each at least 10 seconds long. Returns the cleaned block to paste in the caption.',
  schema: { lines: { type: 'string', required: true, maxLen: 1500 } },
  run: async (_e, a) => {
    const rows: { s: number; t: string }[] = [];
    for (const ln of String(a.lines).split(/\n|;/)) {
      const mt = ln.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*[-:.)]?\s*(.+)$/);
      if (mt) rows.push({ s: (Number(mt[1] ?? 0) * 60 + Number(mt[2])) * 60 + Number(mt[3]), t: mt[4].trim().slice(0, 60) });
    }
    rows.sort((x, y) => x.s - y.s);
    const bad: string[] = [];
    if (rows.length < 3) bad.push('Kam se kam 3 chapter chahiye.');
    if (rows[0] && rows[0].s !== 0) bad.push('Pehla chapter 0:00 par hona chahiye.');
    for (let i = 1; i < rows.length; i++) if (rows[i].s - rows[i - 1].s < 10) bad.push(`"${rows[i - 1].t}" 10 second se chhota hai.`);
    const f = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + `:${String(x).padStart(2, '0')}`; };
    return (rows.length ? rows.map((r) => `${f(r.s)} ${r.t}`).join('\n') : 'Koi chapter line samajh nahi aayi (format 0:00 Intro).') + (bad.length ? `\n\nSudhaar: ${bad.join(' ')}` : '\n\nChapters theek hain.');
  },
};

export const ytCaptionDraft: Tool = {
  name: 'skill_yt_caption_draft', level: 'L1',
  description: 'Draft only (no AI): a caption/description skeleton with hook line, details, call to action and hashtags, for a video or Short. Boss edits it; nothing is posted.',
  schema: { topic: { type: 'string', required: true, maxLen: 160 }, hook: { type: 'string', maxLen: 160 }, short: { type: 'number' } },
  run: async (_e, a) => {
    const tags = [...new Set(words(String(a.topic)))].slice(0, 3).map((x) => '#' + x.replace(/\s+/g, ''));
    if (Number(a.short) === 1) tags.unshift('#Shorts');
    return [String(a.hook || a.topic), '', Number(a.short) === 1 ? 'Poori video ke liye channel dekhna mat bhoolo.' : 'Is video mein: (2-3 baatein likho)', '', 'Pasand aaye to Like, Share aur Subscribe karo.', '', tags.join(' ')].join('\n');
  },
};

export const ytBestTime: Tool = {
  name: 'skill_yt_best_time', level: 'L0',
  description: 'General guidance on when to post on YouTube for an Indian audience. Not from Boss\'s analytics; say so.',
  schema: { kind: { type: 'string', maxLen: 6 } },
  run: async (_e, a) => String(a.kind ?? '').toLowerCase() === 'short'
    ? 'Short: shaam 6 se raat 9 ya dopahar 12 se 2 (khana/break ka samay). Roz ek hi samay par daalna zyada kaam karta hai. Ye aam andaza hai, aapke channel ke data se nahi.'
    : 'Video: weekend subah 9 se 11 ya shaam 5 se 7 (IST). Pehle 2 ghante ke views dekhne ke liye samay fix rakho. Ye aam andaza hai, aapke channel ke data se nahi. Asli samay ke liye YouTube Studio > Analytics > Audience dekho.',
};


// ---------------------------------------------------------------- v5.2 additions (pure code, no network, no AI)

const stamp = (sec: number): string => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000), x = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(x).padStart(3, '0')}`;
};
const twoLines = (t: string): string => {
  if (t.length <= 42) return t;
  let cut = t.lastIndexOf(' ', Math.ceil(t.length / 2) + 6);
  if (cut < 10) cut = t.indexOf(' ', 10);
  return cut > 0 ? `${t.slice(0, cut)}\n${t.slice(cut + 1)}` : t;
};

/** Script text -> SRT. The cues are spread over the video length in proportion to their text length, so the timing is an ESTIMATE (good for an evenly spoken script). */
export function scriptToSrt(script: string, durationSec: number): string {
  const text = script.replace(/\r/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const cues: string[] = [];
  for (const sentence of text.split(/(?<=[.!?\u0964])\s+/).map((x) => x.trim()).filter(Boolean)) {
    let cur = '';
    for (const w of sentence.split(' ')) {
      if (cur && (cur + ' ' + w).length > 84) { cues.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) cues.push(cur);
  }
  const list = cues.slice(0, 400);
  const total = list.reduce((a, c) => a + c.length, 0) || 1;
  const span = Math.max(2, (durationSec > 0 ? durationSec : text.length / 14) - 0.4);
  let t = 0.2;
  return list.map((c, i) => {
    const len = (c.length / total) * span;
    const out = `${i + 1}\n${stamp(t)} --> ${stamp(Math.max(t + 0.8, t + len - 0.05))}\n${twoLines(c)}`;
    t += len;
    return out;
  }).join('\n\n');
}

export const ytSrt: Tool = {
  name: 'skill_yt_srt', level: 'L0',
  description: 'Turn a spoken script into subtitle (SRT) text with estimated timing over the video length (minutes). To put it on a video use youtube_caption_upload.',
  schema: { script: { type: 'string', required: true, maxLen: 4000 }, minutes: { type: 'number' } },
  run: async (_e, a) => {
    const srt = scriptToSrt(String(a.script), Math.max(0, Number(a.minutes) || 0) * 60);
    return srt ? `SRT (timing andaza hai):\n${srt.slice(0, 2200)}` : 'Script khali hai.';
  },
};

const POWER = /\b(best|top|secret|easy|fast|free|new|guide|how|why|vs|mistakes?|tips?|tricks?|complete|full|asli|sach|raaz|aasan|sabse|bina|kaise|kyun|\d+)\b/i;
export const ytTitleScore: Tool = {
  name: 'skill_yt_title_score', level: 'L0',
  description: 'Score a YouTube title out of 100 with fixes: length, keyword at the front, number/curiosity word, capitals, mobile cut-off. Optional keyword to check.',
  schema: { title: { type: 'string', required: true, maxLen: 200 }, keyword: { type: 'string', maxLen: 60 } },
  run: async (_e, a) => {
    const t = String(a.title).trim(), k = String(a.keyword ?? '').trim().toLowerCase();
    let score = 40; const tips: string[] = [];
    if (t.length >= 35 && t.length <= 70) score += 20; else tips.push(t.length < 35 ? `Chhota hai (${t.length}): keyword aur faayda jodo, 40-65 akshar achha.` : `Lamba hai (${t.length}): mobile par 70 ke baad kat jaata hai.`);
    if (k) { const at = t.toLowerCase().indexOf(k); if (at >= 0 && at <= 25) score += 20; else if (at >= 0) { score += 8; tips.push('Keyword title ke shuru ke 25 aksharon mein lao.'); } else tips.push(`Keyword "${k}" title mein nahi hai.`); } else score += 10;
    if (POWER.test(t)) score += 10; else tips.push('Koi number, "kaise", "sabse" jaisa shabd jodo.');
    const caps = (t.match(/[A-Z]/g) ?? []).length;
    if (t.length > 10 && caps / t.length > 0.5) { score -= 10; tips.push('Bahut zyada CAPITAL hai, spammy lagta hai.'); } else score += 5;
    if (/[!?]{2,}|\p{Extended_Pictographic}{3,}/u.test(t)) { score -= 10; tips.push('!!!, ??? ya bahut emoji hata do.'); } else score += 5;
    return `Title score ${Math.min(100, Math.max(0, score))}/100 (${t.length} akshar)${tips.length ? '\nSudhaar:\n- ' + tips.join('\n- ') : '\nAchha title hai.'}`;
  },
};

export const ytChecklist: Tool = {
  name: 'skill_yt_checklist', level: 'L0',
  description: 'Pre-publish checklist for a YouTube video or Short (what to check before pressing Publish).',
  schema: { kind: { type: 'string', maxLen: 6 } },
  run: async (_e, a) => String(a.kind ?? '').toLowerCase() === 'short'
    ? 'Short checklist:\n1. Vertical 9:16, 60 sec ya kam\n2. Pehle 1.5 second mein hook (bolo ya text)\n3. Subtitle on screen\n4. Title mein keyword + #Shorts\n5. Ant loop jaisa ho (shuru se jud jaye)\n6. Audio saaf, music bolne se dheema\n7. Copyright music nahi\n8. Related video ya playlist se jodo'
    : 'Video checklist:\n1. Pehle 10 second mein hook aur video ka vaada\n2. Title 40-65 akshar, keyword shuru mein\n3. Thumbnail: 3-4 shabd, ek chehra/subject, high contrast\n4. Description ki pehli 2 line mein keyword + hook\n5. 3 hashtag, 12-15 tags\n6. Chapters (0:00 se, 3+)\n7. Subtitle/CC\n8. End screen + card, agli video ka link\n9. Playlist mein daalo\n10. Pinned comment taiyar\n11. Audience: "made for kids" sahi chuna\n12. Public karne ka samay tay',
};

export const ytCtr: Tool = {
  name: 'skill_yt_ctr', level: 'L0',
  description: 'Click-through rate from impressions and clicks (or views from impressions), with a plain verdict.',
  schema: { impressions: { type: 'number', required: true }, clicks: { type: 'number', required: true } },
  run: async (_e, a) => {
    const i = Number(a.impressions), c = Number(a.clicks);
    if (!(i > 0) || c < 0 || c > i) return 'Impressions zero se zyada aur clicks impressions se kam hone chahiye.';
    const r = (c / i) * 100;
    return `CTR ${r.toFixed(2)}%. ${r < 2 ? 'Kam hai: thumbnail aur title badlo.' : r < 5 ? 'Theek-thaak hai (aam range 2-10%, topic par depend karta hai).' : r < 10 ? 'Achha hai.' : 'Bahut achha, par check karo ki impressions kam to nahi.'} Ye aam andaza hai, aapke niche ka alag ho sakta hai.`;
  },
};

export const ytGrowth: Tool = {
  name: 'skill_yt_growth', level: 'L0',
  description: 'How long to reach a subscriber goal: current subs, goal, and subs gained per week (compound growth percent per week optional).',
  schema: { current: { type: 'number', required: true }, goal: { type: 'number', required: true }, per_week: { type: 'number', required: true }, growth_pct: { type: 'number' } },
  run: async (_e, a) => {
    let cur = Number(a.current); const goal = Number(a.goal), pw = Number(a.per_week), g = Number(a.growth_pct) || 0;
    if (!(goal > cur) || !(pw > 0)) return 'Goal abhi ke subscribers se bada aur per_week zero se zyada chahiye.';
    let weeks = 0, add = pw;
    while (cur < goal && weeks < 1040) { cur += add; add *= 1 + g / 100; weeks++; }
    return cur >= goal ? `Lagbhag ${weeks} hafte (${(weeks / 4.345).toFixed(1)} mahine) lagenge${g ? `, har hafte ${g}% badhte hue` : ''}. Ye seedha hisaab hai, guarantee nahi.` : 'Is raftaar se 20 saal mein bhi nahi, raftaar badhani hogi.';
  },
};

export const youtubeSkills: Tool[] = [ytTags, ytHashtags, ytCheck, ytChapters, ytCaptionDraft, ytBestTime, ytSrt, ytTitleScore, ytChecklist, ytCtr, ytGrowth];
