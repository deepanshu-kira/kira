// "Is this reel the same as one already made?" Plain code on the reel's note (its short description). Keep in step with shorts/brandmedia/unique.py.
export const SIMILAR = 0.6; // share of meaningful words two notes have in common (0 to 1)
export const MIN_WORDS = 5; // very short notes are never compared: two different videos can both be called "promo video"
const STOP = new Set('a an the and or of for to in on with is are be this that how why what your you our ka ke ki ko se mein me par aur ya hai hain ho kya kaise kyun apna apne apni ek ye yeh wo reel video post scaleara batata batati dikhata dikhati sikhata'.split(' '));
export function words(text: string): Set<string> {
  return new Set((String(text ?? '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)));
}
export function sameIdea(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (x.size < MIN_WORDS || y.size < MIN_WORDS) return false;
  let both = 0; for (const w of x) if (y.has(w)) both += 1;
  return both / (x.size + y.size - both) >= SIMILAR;
}
export const isRepeat = (note: string, used: string[]): boolean => used.some((u) => sameIdea(note, u));
