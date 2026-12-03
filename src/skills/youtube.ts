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

export const youtubeSkills: Tool[] = [ytTags, ytHashtags, ytCheck, ytChapters, ytCaptionDraft, ytBestTime];
