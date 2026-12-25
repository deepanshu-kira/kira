// Reach analysis: pure rules (no network). A "fix" only changes a bounded KIRA setting; it never edits code.
export type Level = 'bad' | 'warn' | 'info';
export interface Finding { id: string; level: Level; title: string; why: string; todo: string; fix?: { key: string; to: string } }
export interface YtVid { id: string; publishedAt: string; privacy: string; durationSec: number; views: number; likes: number; comments: number; avgPct?: number; engaged?: number }
export interface IgPost { ts: number; product: string; caption: string; likes: number; comments: number; reach?: number; shares?: number; saved?: number }

const DAY = 86_400_000;
export const MIN_SAMPLE = 5;
export const COOLDOWN_MS = 10 * DAY; // one setting is changed at most once in 10 days, so its effect can be seen
export const istHour = (ms: number): number => new Date(ms + 5.5 * 3_600_000).getUTCHours();
export const median = (a: number[]): number => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Best hour and the weakest of the current slots, only when both have 3+ posts and the best is 1.5x better. */
function betterHour(items: { at: number; score: number }[], slots: string[]): { drop: string; add: string } | null {
  const by = new Map<number, number[]>();
  for (const x of items) by.set(istHour(x.at), [...(by.get(istHour(x.at)) ?? []), x.score]);
  const rated = [...by].filter(([h, v]) => v.length >= 3 && h >= 7 && h <= 22).map(([h, v]) => ({ h, m: median(v) })).sort((a, b) => b.m - a.m);
  const best = rated[0];
  if (!best || slots.some((s) => Number(s.slice(0, 2)) === best.h)) return null;
  const mine = slots.map((s) => ({ s, m: rated.find((r) => r.h === Number(s.slice(0, 2)))?.m })).filter((x): x is { s: string; m: number } => x.m !== undefined).sort((a, b) => a.m - b.m);
  return mine[0] && best.m >= mine[0].m * 1.5 ? { drop: mine[0].s, add: `${String(best.h).padStart(2, '0')}:00` } : null;
}

export function analyzeYt(videos: YtVid[], cur: { seconds: number; slots: string[] }, now: number): Finding[] {
  const out: Finding[] = [];
  const shorts = videos.filter((v) => v.durationSec > 0 && v.durationSec <= 180);
  const recent = shorts.filter((v) => now - Date.parse(v.publishedAt) < 7 * DAY);
  const hidden = recent.filter((v) => v.privacy !== 'public');
  if (hidden.length) out.push({ id: 'yt_private', level: 'bad', title: `${hidden.length} Short public nahi hain`, why: 'Private/unlisted video ko YouTube kisi ko nahi dikhata.', todo: 'Studio mein visibility dekho. Agar apne-aap private ho rahi hain to YouTube API project ka audit pass karwana padega.' });
  if (recent.length < 7) out.push({ id: 'yt_gap', level: 'warn', title: `Pichhle 7 din mein sirf ${recent.length} Short`, why: 'Gap se channel ko test karne ke mauke kam milte hain.', todo: 'GitHub > Actions mein "Daily YouTube Short" ke fail run dekho.' });
  // judge only public Shorts that had 3 days to collect views
  const old = shorts.filter((v) => v.privacy === 'public' && now - Date.parse(v.publishedAt) > 3 * DAY);
  if (old.length < MIN_SAMPLE) { out.push({ id: 'yt_data', level: 'info', title: 'Abhi data kam hai', why: `3 din se purani ${old.length} public Short hain; faisle ke liye kam se kam ${MIN_SAMPLE} chahiye.`, todo: 'Posting jaari rakho.' }); return out; }
  const pct = old.map((v) => v.avgPct).filter((x): x is number => typeof x === 'number');
  if (pct.length >= MIN_SAMPLE && median(pct) < 70) {
    const to = Math.max(25, cur.seconds - 5);
    out.push({ id: 'yt_retention', level: 'bad', title: `Log Short poori nahi dekhte (median ${Math.round(median(pct))}%)`, why: 'Kam watch % wali Short ko feed aage nahi badhata.', todo: `Script chhoti karo (${to} second).`, ...(to < cur.seconds ? { fix: { key: 'tune_short_seconds', to: String(to) } } : {}) });
  }
  const stay = old.filter((v) => typeof v.engaged === 'number' && v.views > 20).map((v) => (v.engaged as number) / v.views);
  if (stay.length >= MIN_SAMPLE && median(stay) < 0.6) out.push({ id: 'yt_hook', level: 'bad', title: `Shuru mein hi swipe (sirf ${Math.round(median(stay) * 100)}% rukte hain)`, why: 'Pehla frame aur pehli line rok nahi pa rahe.', todo: 'Hook chhota aur seedha rakho.', fix: { key: 'tune_hook', to: 'strong' } });
  const views = old.reduce((a, v) => a + v.views, 0);
  if (views > 200 && old.reduce((a, v) => a + v.likes + v.comments, 0) / views < 0.02) out.push({ id: 'yt_cta', level: 'warn', title: 'Like/comment bahut kam (2% se neeche)', why: 'Dekhne wale react nahi kar rahe.', todo: 'Ant mein aasaan A-ya-B sawaal poochho.', fix: { key: 'tune_cta', to: 'strong' } });
  const h = betterHour(old.map((v) => ({ at: Date.parse(v.publishedAt), score: v.views })), cur.slots);
  if (h) out.push({ id: 'yt_time', level: 'warn', title: `${h.add} wali Short behtar chalti hain`, why: `Is ghante ke views ${h.drop} se kam se kam 1.5 guna hain.`, todo: `${h.drop} ki jagah ${h.add} par daalo.`, fix: { key: 'shorts_slots', to: cur.slots.map((s) => (s === h.drop ? h.add : s)).sort().join(',') } });
  if (!out.some((f) => f.level !== 'info')) out.push({ id: 'yt_ok', level: 'info', title: 'Jaanche gaye numbers mein badi dikkat nahi', why: `${old.length} Short dekhi, median ${Math.round(median(old.map((v) => v.views)))} views.`, todo: 'Topic aur thumbnail ke prayog karo.' });
  return out;
}

export function analyzeIg(posts: IgPost[], cfg: { on: boolean; reels: number; reelTimes: string[]; followers: number }, now: number): Finding[] {
  const out: Finding[] = [];
  const last = Math.max(0, ...posts.map((p) => p.ts));
  if (now - last > 3 * DAY) out.push({ id: 'ig_gap', level: 'bad', title: '3 din se koi post nahi', why: 'Post ke bina reach nahi aati.', todo: cfg.on ? 'Instagram > Queue mein fail posts aur stock dekho.' : 'Roz ka auto-post ON karo.' });
  const old = posts.filter((p) => p.ts && now - p.ts > 2 * DAY);
  if (old.length < MIN_SAMPLE) { out.push({ id: 'ig_data', level: 'info', title: 'Abhi data kam hai', why: `2 din se purani ${old.length} post hain; ${MIN_SAMPLE} chahiye.`, todo: 'Posting jaari rakho.' }); return out; }
  const rated = old.filter((p) => typeof p.reach === 'number');
  const reach = median(rated.map((p) => p.reach as number));
  if (rated.length >= MIN_SAMPLE && cfg.followers > 0 && reach < cfg.followers * 0.3) {
    out.push({ id: 'ig_reach', level: 'bad', title: `Median reach ${Math.round(reach)}, followers ${cfg.followers}`, why: 'Post aapke apne followers ke chhote hisse tak hi pahunch rahi hai.', todo: cfg.reels > 2 ? 'Roz ki reels 2 karo aur har ek par zyada dhyan do (ye ek prayog hai).' : 'Naye topic aur pehle 2 second badlo.', ...(cfg.reels > 2 ? { fix: { key: 'ig_daily_reels', to: '2' } } : {}) });
  }
  const acts = rated.reduce((a, p) => a + (p.shares ?? 0) + (p.saved ?? 0), 0), total = rated.reduce((a, p) => a + (p.reach ?? 0), 0);
  if (total > 200 && acts / total < 0.01) out.push({ id: 'ig_share', level: 'warn', title: 'Share/save bahut kam', why: 'Share aur save se post naye logon tak jaati hai.', todo: 'Caption mein save/share karne layak faayda do.', fix: { key: 'ig_growth_hint', to: 'Open with one concrete useful tip in the first line, and give one clear reason to save or send this post to a business owner. Use at most 5 specific hashtags.' } });
  if (median(old.map((p) => (p.caption.match(/#/g) ?? []).length)) > 10) out.push({ id: 'ig_tags', level: 'warn', title: 'Har post par 10 se zyada hashtag', why: 'Bahut saare aam hashtag se sahi audience tay nahi hoti.', todo: '3 se 5 khaas hashtag rakho.', fix: { key: 'ig_growth_hint', to: 'Use only 3 to 5 specific hashtags.' } });
  const h = betterHour(rated.map((p) => ({ at: p.ts, score: p.reach as number })), cfg.reelTimes);
  if (h) out.push({ id: 'ig_time', level: 'warn', title: `${h.add} par reach behtar`, why: `${h.drop} se kam se kam 1.5 guna.`, todo: `Reel ${h.drop} ki jagah ${h.add} par.`, fix: { key: 'ig_daily_rtimes', to: cfg.reelTimes.map((s) => (s === h.drop ? h.add : s)).sort().join(',') } });
  if (!out.some((f) => f.level !== 'info')) out.push({ id: 'ig_ok', level: 'info', title: 'Jaanche gaye numbers mein badi dikkat nahi', why: `${old.length} post dekhi.`, todo: 'Content ke naye prayog karo.' });
  return out;
}
