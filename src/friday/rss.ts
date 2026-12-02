import { redact } from '../security/filter.ts';

export interface NewsItem { title: string; link: string; source: string; pubMs: number }

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => ENT[m] ?? m);
const unCdata = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');
const tag = (xml: string, name: string): string => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? decode(unCdata(m[1])).replace(/<[^>]+>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
};

/** Tiny RSS 2.0 parser. Everything in a feed is untrusted text: it is cleaned and shown, never obeyed. */
export function parseRss(xml: string, max = 5): NewsItem[] {
  const out: NewsItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const it = m[0];
    const link = tag(it, 'link');
    let title = tag(it, 'title');
    let source = tag(it, 'source');
    if (!source) { const dash = title.lastIndexOf(' - '); if (dash > 10) source = title.slice(dash + 3); }
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)); // Google News appends " - Source"
    if (!title || !/^https:\/\//i.test(link)) continue; // https links only
    if (/rss feed url is deprecated/i.test(title)) continue; // Google's placeholder item for retired feed URLs is not a headline
    const pubMs = Date.parse(tag(it, 'pubDate'));
    out.push({ title: redact(title).slice(0, 140), link: link.slice(0, 300), source: source.slice(0, 40), pubMs: Number.isFinite(pubMs) ? pubMs : 0 });
    if (out.length >= max) break;
  }
  return out.sort((a, b) => b.pubMs - a.pubMs);
}

const gnews = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
/** One query for the whole watchlist (one fetch, not one per stock). Symbols are validated upstream. */
export const watchlistNewsUrl = (symbols: string[]) => gnews(`(${symbols.slice(0, 8).join(' OR ')}) stock NSE when:1d`);
/** Free-text news search (last 3 days). Quotes and angle brackets are stripped. */
export const queryNewsUrl = (q: string) => gnews(`${q.replace(/["<>]/g, ' ').slice(0, 80)} when:3d`);
export const marketNewsUrl = () => gnews('Sensex Nifty Indian stock market when:1d');

export async function fetchNews(url: string, max: number): Promise<NewsItem[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/rss+xml, application/xml, text/xml' } });
  if (!res.ok) throw new Error(`rss ${res.status}`);
  return parseRss((await res.text()).slice(0, 400_000), max);
}

export function fmtNews(items: NewsItem[]): string {
  return items.map((n) => `- ${n.title}${n.source ? ` (${n.source})` : ''}\n  ${n.link}`).join('\n');
}
