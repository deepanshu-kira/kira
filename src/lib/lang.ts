// v3.4 language layer: pure functions, no I/O, no AI. They make the plain-code paths (intents, router, memory search, /say, time hints) understand
// the way Boss really talks: Hindi in Devanagari, Hinglish with any spelling, spoken numbers ("do sau", "dhai hazaar"), typos,
// Devanagari stock names, and a guess of which language a message is in (so the AI can be told to answer in it).
// Nothing here ever changes what is SAVED unless a caller chooses to (only the expense amount is); callers use the result for MATCHING.
import { H99 } from '../skills/hindi.ts';

export type LangCode = 'en' | 'hinglish' | 'hi' | 'mr' | 'bho' | 'ne' | 'pa' | 'bn' | 'gu' | 'or' | 'ta' | 'te' | 'kn' | 'ml' | 'ur';
export const LANG_NAME: Record<LangCode, string> = {
  en: 'English', hinglish: 'Hinglish', hi: 'Hindi', mr: 'Marathi', bho: 'Bhojpuri', ne: 'Nepali', pa: 'Punjabi', bn: 'Bengali', gu: 'Gujarati',
  or: 'Odia', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', ur: 'Urdu',
};

const nfc = (s: string): string => s.normalize('NFC');
const key = (s: string): string => nfc(s.toLowerCase());
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordSet = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean).map(key));
const DEV_DIGITS = /[०-९]/g;
const asciiDigitsOf = (s: string): string => s.replace(DEV_DIGITS, (d) => String(d.charCodeAt(0) - 0x966));

/** Optimal-string-alignment distance: one insert, delete, change or swap of two neighbours = 1 ("dikhoa" is 1 away from "dikhao"). */
export function editDistance(a: string, b: string): number {
  const n = a.length, m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

// ---------------------------------------------------------------- spoken numbers

type Atom =
  | { k: 'D'; v: number }
  | { k: 'S'; v: number; strong: boolean; tens: boolean }
  | { k: 'M'; v: number }
  | { k: 'F'; f: 'frac' | 'saade' | 'paune'; v: number };

const NUM = new Map<string, { v: number; strong: boolean; tens: boolean }>();
const MULT = new Map<string, number>();
const FRAC = new Map<string, { f: 'frac' | 'saade' | 'paune'; v: number }>();
const addN = (v: number, strong: boolean, ...ws: string[]) => { for (const w of ws) NUM.set(key(w), { v, strong, tens: false }); };

// "weak" words (one..ten) are also ordinary words ("kar do", "ek baar"), so they only count as part of a bigger number phrase.
addN(1, false, 'ek', 'one'); addN(2, false, 'do', 'two'); addN(3, false, 'teen', 'three'); addN(4, false, 'char', 'chaar', 'four');
addN(5, false, 'paanch', 'panch', 'paach', 'five'); addN(6, false, 'chhe', 'chhah', 'chah', 'cheh', 'chhaa', 'six'); addN(7, false, 'saat', 'seven');
addN(8, false, 'aath', 'ath', 'eight'); addN(9, false, 'nau', 'nine'); addN(10, false, 'das', 'dus', 'ten');
// 11..99 in Roman Hindi (common spellings). "saath" (60) is left out on purpose: it means "with".
const ROMAN_11_99: [number, string][] = [
  [11, 'gyarah gyaarah giyarah'], [12, 'barah baarah'], [13, 'terah'], [14, 'chaudah chaudaa'], [15, 'pandrah pandra'], [16, 'solah sola'], [17, 'satrah satra'],
  [18, 'atharah atharaa adhaara'], [19, 'unnis unnees'], [20, 'bees'], [21, 'ikkis ikkees'], [22, 'baais baees'], [23, 'teis teeis'], [24, 'chaubis chaubees'],
  [25, 'pachchis pachees pacchis pachis pachchees'], [26, 'chhabbis chhabees'], [27, 'sattais sattaees'], [28, 'atthais atthaees'], [29, 'unatis unatees'],
  [30, 'tees'], [31, 'iktis iktees'], [32, 'battis battees'], [33, 'taintis'], [34, 'chauntis'], [35, 'paintis'], [36, 'chhattis'], [37, 'saintis'], [38, 'adtis'],
  [39, 'untalis'], [40, 'chalis chaalis'], [41, 'iktalis'], [42, 'bayalis'], [43, 'taintalis'], [44, 'chauvalis'], [45, 'paintalis'], [46, 'chhiyalis'],
  [47, 'saintalis'], [48, 'adtalis'], [49, 'unchas'], [50, 'pachas pachaas'], [51, 'ikyavan'], [52, 'bavan'], [53, 'tirpan'], [54, 'chauvan'], [55, 'pachpan'],
  [56, 'chhappan'], [57, 'sattavan'], [58, 'atthavan'], [59, 'unsath'], [61, 'iksath'], [62, 'basath'], [63, 'tirsath'], [64, 'chausath'], [65, 'paisath'],
  [66, 'chhiyasath'], [67, 'sarsath'], [68, 'adsath'], [69, 'unhattar'], [70, 'sattar'], [71, 'ikhattar'], [72, 'bahattar'], [73, 'tihattar'], [74, 'chauhattar'],
  [75, 'pachattar pichattar pachhattar'], [76, 'chhihattar'], [77, 'satattar'], [78, 'athattar'], [79, 'unyasi'], [80, 'assi'], [81, 'ikyasi'], [82, 'bayasi'],
  [83, 'tirasi'], [84, 'chaurasi'], [85, 'pachasi'], [86, 'chhiyasi'], [87, 'sattasi'], [88, 'atthasi'], [89, 'navasi'], [90, 'nabbe'], [91, 'ikyanave'],
  [92, 'banave'], [93, 'tiranave'], [94, 'chauranave'], [95, 'panchanave'], [96, 'chhiyanave'], [97, 'sattanave'], [98, 'atthanave'], [99, 'ninyanave'],
];
for (const [v, ws] of ROMAN_11_99) addN(v, true, ...ws.split(' '));
addN(11, true, 'eleven'); addN(12, true, 'twelve'); addN(13, true, 'thirteen'); addN(14, true, 'fourteen'); addN(15, true, 'fifteen'); addN(16, true, 'sixteen');
addN(17, true, 'seventeen'); addN(18, true, 'eighteen'); addN(19, true, 'nineteen');
[['twenty', 20], ['thirty', 30], ['forty', 40], ['fourty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90]].forEach(([w, v]) => NUM.set(w as string, { v: v as number, strong: true, tens: true }));
// Devanagari 1..99 come straight from the Hindi-words table used by the number-to-words skill, plus the usual alternative spellings.
H99.forEach((w, i) => { if (i >= 1 && i <= 99) addN(i, i > 10, w); });
addN(5, false, 'पांच'); addN(6, false, 'छः', 'छ:', 'छे'); addN(14, true, 'चौदा'); addN(18, true, 'अठारा', 'अट्ठारह'); addN(22, true, 'बाइस'); addN(27, true, 'सत्ताइस'); addN(28, true, 'अट्ठाइस');
addN(45, true, 'पैंतालिस'); addN(65, true, 'पैंसठ'); addN(10, false, 'दस');

for (const w of ['sau', 'hundred', 'सौ']) MULT.set(key(w), 100);
for (const w of ['hazaar', 'hazar', 'hajaar', 'hajar', 'thousand', 'हज़ार', 'हजार']) MULT.set(key(w), 1000);
for (const w of ['lakh', 'lac', 'laakh', 'लाख']) MULT.set(key(w), 100_000);
for (const w of ['crore', 'karod', 'karor', 'करोड़', 'करोड']) MULT.set(key(w), 10_000_000);
// "dhai hazaar" 2500, "dedh lakh" 150000, "sava sau" 125, "saade teen sau" 350, "paune do sau" 175. They only count when a multiplier follows.
for (const w of ['dhai', 'dhaai', 'dhayi', 'ढाई', 'अढ़ाई']) FRAC.set(key(w), { f: 'frac', v: 2.5 });
for (const w of ['dedh', 'डेढ़', 'डेढ']) FRAC.set(key(w), { f: 'frac', v: 1.5 });
for (const w of ['sava', 'sawa', 'सवा']) FRAC.set(key(w), { f: 'frac', v: 1.25 });
for (const w of ['adha', 'aadha', 'आधा']) FRAC.set(key(w), { f: 'frac', v: 0.5 });
for (const w of ['saade', 'sade', 'sadhe', 'saadhe', 'साढ़े', 'साढे']) FRAC.set(key(w), { f: 'saade', v: 0.5 });
for (const w of ['paune', 'paun', 'पौने', 'पौन']) FRAC.set(key(w), { f: 'paune', v: -0.25 });

/** One word -> its small number (1..99), or null. "pachas" 50, "पाँच" 5, "chai" null. */
export function wordToNumber(word: string): number | null {
  return NUM.get(key(word))?.v ?? null;
}

interface Tk { t: string; type: 'd' | 'w' | 's' | 'o'; atom?: Atom; low?: string }
function lex(s: string): Tk[] {
  const out: Tk[] = [];
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)|([\p{L}\p{M}]+)|(\s+)|([\s\S])/gu)) {
    if (m[1] !== undefined) out.push({ t: m[0], type: 'd', atom: { k: 'D', v: Number(m[1]) } });
    else if (m[2] !== undefined) {
      const k = key(m[2]);
      const mul = MULT.get(k), fr = FRAC.get(k), n = NUM.get(k);
      const atom: Atom | undefined = mul !== undefined ? { k: 'M', v: mul } : fr ? { k: 'F', f: fr.f, v: fr.v } : n ? { k: 'S', v: n.v, strong: n.strong, tens: n.tens } : undefined;
      out.push({ t: m[0], type: 'w', atom, low: k });
    } else if (m[3] !== undefined) out.push({ t: m[0], type: 's' });
    else out.push({ t: m[0], type: 'o' });
  }
  return out;
}

/** Index of the next word/number token after i (over plain spaces, or one "-" between two words: "twenty-five"). -1 if there is none right after. */
function nextIdx(tk: Tk[], i: number): number {
  let j = i + 1;
  if (tk[j]?.type === 's') j++;
  else if (tk[j]?.t === '-' && tk[i].type === 'w' && tk[j + 1]?.type === 'w') j++;
  return j < tk.length && (tk[j].type === 'd' || tk[j].type === 'w') ? j : -1;
}
/** The next non-space token after i, whatever it is ('' at the end). */
function afterTok(tk: Tk[], i: number): string {
  let j = i + 1;
  while (j < tk.length && tk[j].type === 's') j++;
  return j < tk.length ? (tk[j].low ?? tk[j].t) : '';
}

const UNIT_NEXT = new Set(['baje', 'bje', 'bajkar', 'bajne', 'minute', 'minutes', 'min', 'mins', 'ghante', 'ghanta', 'ghantey', 'hour', 'hours', 'hr', 'hrs', 'din', 'day', 'days', 'second', 'seconds', 'sec', 'secs', 'hafte', 'hafta', 'week', 'weeks', 'mahine', 'mahina', 'month', 'months', 'saal', 'year', 'years', 'बजे', 'मिनट', 'घंटे', 'दिन']);
const CURRENCY = new Set(['rupaye', 'rupay', 'rupees', 'rupee', 'rs', 'रुपये', 'रुपए', '₹']);
/** A small number that follows hundreds/thousands ("ek sau PAANCH") only joins when the sentence clearly ends there or a currency follows. */
const tailEnd = (tk: Tk[], i: number): boolean => { const a = afterTok(tk, i); return a === '' || CURRENCY.has(a) || /^[^\p{L}\p{M}\p{N}]/u.test(a); };

interface Run { value: number; last: number }
function parseRun(tk: Tk[], i0: number, loose: boolean): Run | null {
  let total = 0, cur = 0, j = i0, last = i0;
  let afterSau = false, afterTens = false, big = Infinity, any = false;
  const at = (x: number): Atom | undefined => (x >= 0 ? tk[x]?.atom : undefined);
  while (j >= 0) {
    const a = at(j);
    if (!a) break;
    if (a.k === 'D') {
      if (cur !== 0) break;
      const n = nextIdx(tk, j), m = at(n);
      if (m?.k !== 'M' || (m.v === 100 ? a.v >= 100 : a.v >= 1000) || m.v >= big) break;
      if (m.v === 100) { cur = a.v * 100; afterSau = true; } else { total += a.v * m.v; big = m.v; afterSau = false; }
      afterTens = false; any = true; last = n; j = nextIdx(tk, n); continue;
    }
    if (a.k === 'M') {
      if (cur === 0) break; // a lone "sau" / "hazaar" is a word, not a number
      if (a.v === 100) { if (cur >= 100) break; cur *= 100; afterSau = true; } else { if (a.v >= big) break; total += cur * a.v; cur = 0; big = a.v; afterSau = false; }
      afterTens = false; any = true; last = j; j = nextIdx(tk, j); continue;
    }
    if (a.k === 'F') {
      if (cur !== 0) break;
      const n1 = nextIdx(tk, j), a1 = at(n1);
      let val: number, end: number, mult: number;
      if (a.f === 'frac') {
        if (a1?.k !== 'M') break;
        val = a.v * a1.v; end = n1; mult = a1.v;
      } else {
        if (!a1 || (a1.k !== 'S' && a1.k !== 'D') || a1.v > 99 || !Number.isInteger(a1.v)) break;
        const n2 = nextIdx(tk, n1), a2 = at(n2);
        if (a2?.k !== 'M') break;
        val = (a1.v + a.v) * a2.v; end = n2; mult = a2.v;
      }
      if (mult >= big) break;
      if (mult === 100) { cur = val; afterSau = true; } else { total += val; big = mult; afterSau = false; }
      afterTens = false; any = true; last = end; j = nextIdx(tk, end); continue;
    }
    // a small number word
    let ok = false;
    if (cur === 0) {
      const n = nextIdx(tk, j), m = at(n);
      if (a.strong) ok = true;
      else if (m?.k === 'M' && m.v < big) ok = true; // "do sau", "ek hazaar"
      else if (total > 0 && tailEnd(tk, j)) ok = true; // "ek hazaar paanch rupaye"
      else if (loose && j === i0 && !any && UNIT_NEXT.has(afterTok(tk, j))) ok = true; // "paanch baje", "das minute baad"
      if (ok) { cur = a.v; afterTens = a.tens; afterSau = false; }
    } else if (afterSau && a.v < 100 && (a.strong || tailEnd(tk, j))) { ok = true; cur += a.v; afterSau = false; afterTens = a.tens; }
    else if (afterTens && a.v < 10) { ok = true; cur += a.v; afterTens = false; }
    if (!ok) break;
    any = true; last = j; j = nextIdx(tk, j);
  }
  if (!any) return null;
  return { value: Math.round(total + cur), last };
}

/** "kharcha do sau chai" -> "kharcha 200 chai", "saade teen sau" -> "350", "दो हज़ार पाँच सौ" -> "2500", "twenty five" -> "25", Devanagari digits -> 0-9.
 *  Everyday words that look like numbers are left alone ("kar do", "ek baar", "do teen din", "sau rupaye").
 *  loose = also turn a single small number word that sits in front of a time/unit word into a digit ("paanch baje" -> "5 baje"); used by the time parser. */
export function spokenNumbers(input: string, loose = false): string {
  const tk = lex(asciiDigitsOf(input));
  let out = '';
  for (let i = 0; i < tk.length;) {
    const r = tk[i].atom ? parseRun(tk, i, loose) : null;
    if (r) { out += String(r.value); i = r.last + 1; } else { out += tk[i].t; i++; }
  }
  return out;
}

// ---------------------------------------------------------------- Devanagari commands -> Roman, Hinglish spellings, typos

const DEV_WORDS = new Map<string, string>();
const DEV_LIST = `
मेरे=mere मेरा=mera मेरी=meri मुझे=mujhe मैं=main मैंने=maine मै=mai हम=hum तुम=tum आप=aap का=ka की=ki के=ke को=ko से=se में=mein पर=par पे=pe है=hai हैं=hain हूँ=hoon हूं=hoon हो=ho था=tha थी=thi
क्या=kya कब=kab कैसे=kaise कौन=kaun कहाँ=kahan कहां=kahan कितने=kitne कितना=kitna कितनी=kitni क्यों=kyun आज=aaj कल=kal परसों=parso अभी=abhi और=aur भी=bhi यह=yeh ये=ye वह=woh वो=wo
नहीं=nahi नही=nahi हाँ=haan हां=haan जी=ji मत=mat
दिखाओ=dikhao दिखा=dikha दिखाइए=dikhao दिखाइये=dikhao दिखाएं=dikhao दिखाये=dikhao बताओ=batao बता=bata बताइए=batao बताइये=batao बताएं=batao सुनाओ=sunao सुनाइए=sunao
खोलो=kholo खोल=khol खोलिए=kholo चालू=chalu चलाओ=chalao बंद=band रोको=roko रुको=ruko करो=karo कर=kar दो=do दीजिए=dijiye दीजिये=dijiye कीजिए=kijiye कीजिये=kijiye
लगाओ=lagao लगा=laga बनाओ=banao याद=yaad दिलाना=dilana दिलाओ=dilao पढ़ो=padho देखो=dekho भेजो=bhejo भेज=bhej भेजना=bhejna हटाओ=hatao मिटाओ=mitao जोड़ो=jodo लिखो=likho सेट=set
रहने=rehne रद्द=radd चला=chala रोक=rok ठीक=theek अप्रूव=approve मंज़ूर=manzoor मंजूर=manzoor कन्फर्म=confirm रिजेक्ट=reject कैंसिल=cancel ओके=ok यस=yes नो=no ज़रूर=zaroor जरूर=zaroor बिल्कुल=bilkul
दीजिए=dijiye
टास्क=task टास्क्स=tasks नोट=note नोट्स=notes आदत=habit आदतें=habits गोल=goal गोल्स=goals रिमाइंडर=reminder रिमाइंडर्स=reminders अलार्म=alarm टाइमर=timer टॉर्च=torch प्लान=plan
पोर्टफोलियो=portfolio वॉचलिस्ट=watchlist वाचलिस्ट=watchlist भाव=bhav प्राइस=price स्टॉक=stock निफ्टी=nifty सेंसेक्स=sensex कैलेंडर=calendar मीटिंग=meeting मेल=mail ईमेल=email इनबॉक्स=inbox
खर्चा=kharcha खर्च=kharch बजट=budget डायरी=diary मूड=mood खबर=khabar न्यूज=news वीडियो=video यूट्यूब=youtube मौसम=mausam पैसे=paise टाइम=time
बजे=baje बजकर=bajkar बजने=bajne मिनट=minute घंटे=ghante घंटा=ghanta दिन=din बाद=baad सुबह=subah दोपहर=dopahar शाम=shaam रात=raat हफ्ते=hafte अगले=agle अगला=agla
सोमवार=somvar मंगलवार=mangalvar बुधवार=budhvar गुरुवार=guruvar शुक्रवार=shukravar शनिवार=shanivar रविवार=ravivar
साढ़े=saade साढे=saade सवा=sava पौने=paune पौन=paun डेढ़=dedh डेढ=dedh ढाई=dhai`;
for (const pair of DEV_LIST.split(/\s+/)) { const i = pair.indexOf('='); if (i > 0) DEV_WORDS.set(key(pair.slice(0, i)), pair.slice(i + 1)); }

/** Two-word forms that mean one command: "dikha do" -> "dikhao". */
function foldPhrases(s: string): string {
  return s
    .replace(/\bdikha\s+(?:do|dijiye|dijiyega|dena|den)\b/gi, 'dikhao')
    .replace(/\bbata\s+(?:do|dijiye|dijiyega|dena|den)\b/gi, 'batao')
    .replace(/\bsuna\s+(?:do|dijiye|dena)\b/gi, 'sunao')
    .replace(/\bport[\s-]+folio\b/gi, 'portfolio');
}

/** Devanagari command words in Roman, other Devanagari words (names, stocks, ...) untouched: "मेरे टास्क दिखा दो" -> "mere task dikhao". */
export function romanizeCommands(text: string): string {
  const s = nfc(text).replace(/[\p{L}\p{M}]+/gu, (w) => (/[ऀ-ॿ]/.test(w) ? DEV_WORDS.get(key(w)) ?? w : w));
  return foldPhrases(s);
}

// canonical Roman spelling -> the other ways people (and voice typing) write it
const VARIANTS: Record<string, string> = {
  dikhao: 'dikhaao dikhaiye dikhaiyega dikhaye dikhaie dikhayiye dikhaiyo dikhaoo dikhau',
  batao: 'bataao bataiye bataiyega bataye btao btaao bta batayiye bataoo',
  sunao: 'sunaao sunaiye sunaiyega sunaye',
  kholo: 'kholiye kholiyega kholein kholen kholoo',
  bhav: 'bhaav bhaaw bhaw',
  kharcha: 'kharchaa kharchha kharcah kharchah',
  reminders: 'remainders reminderz rimainders remindars',
  reminder: 'remainder reminderr rimainder remindar',
  portfolio: 'portfoilo portfolyo portfollio portpholio portfolo portfolioo porfolio portfolia',
  watchlist: 'wathclist watchlst watchlis',
  task: 'taask taskk', tasks: 'taasks taskss',
  mere: 'merey meray', mera: 'meraa', meri: 'merii',
  kitne: 'kitney kitnay kitnee', kitna: 'kitnaa', kitni: 'kitnee',
  baje: 'baaje bajey bajay',
  hain: 'hein hen',
  kahan: 'kahaan',
  nahi: 'nahin nhi nahii nahee nhin',
  haan: 'haa han',
  theek: 'thik theak',
  plan: 'plaan',
  alarm: 'alaram alarum', timer: 'timar',
  expense: 'expence', expenses: 'expences',
  yaar: 'yar',
  kiraya: 'kiraaya',
  dawai: 'dawaai davai davaai',
  janamdin: 'janmdin janmadin janamdinn',
  birthday: 'bday birthdy bithday',
  chalu: 'chaalu', ghante: 'ghantey', shaam: 'sham',
};
const VAR_MAP = new Map<string, string>();
for (const [canon, vs] of Object.entries(VARIANTS)) for (const v of vs.split(' ')) if (v && v !== canon) VAR_MAP.set(v, canon);

/** Standard Hinglish spellings ("dikhaiye" -> "dikhao", "remainders" -> "reminders", "kitney baaje" -> "kitne baje"). Other words keep their letters and case. */
export function canonicalHinglish(text: string): string {
  const s = text.replace(/[A-Za-z']+/g, (w) => VAR_MAP.get(w.toLowerCase()) ?? w);
  return foldPhrases(s);
}

// Long, distinctive command words that a one-letter slip can be repaired to. Short and ordinary words are never "repaired".
const TYPO_VOCAB = ['portfolio', 'watchlist', 'reminder', 'reminders', 'calendar', 'dikhao', 'kharcha', 'whatsapp', 'flashlight', 'workout', 'schedule', 'briefing', 'sensex'];
const TYPO_SAFE = wordSet('reminded remained reminders calendars scheduled schedules workouts kharche');
export function fixTypos(text: string): string {
  return text.replace(/[A-Za-z]{6,}/g, (w) => {
    const lw = w.toLowerCase();
    if (TYPO_VOCAB.includes(lw) || TYPO_SAFE.has(lw)) return w;
    for (const v of TYPO_VOCAB) if (v[0] === lw[0] && Math.abs(v.length - lw.length) <= 1 && editDistance(lw, v) <= 1) return v;
    return w;
  });
}

// the first word of a "write" sentence, in its usual wrong spellings, so "kharchaa 200 chai" and "खर्चा 200 चाय" still start an expense
const LEAD_VARIANTS: Record<string, string> = {
  kharcha: 'kharchaa kharchha kharcah kharchah खर्चा खर्च ख़र्च खरचा खर्चे',
  task: 'taask taskk टास्क टॉस्क',
  note: 'noot नोट',
  idea: 'aidea ideaa आइडिया',
  habit: 'habbit aadat आदत',
  diary: 'diarry daiary डायरी',
  mood: 'मूड',
};
const LEAD_MAP = new Map<string, string>();
for (const [canon, vs] of Object.entries(LEAD_VARIANTS)) for (const v of vs.split(' ')) LEAD_MAP.set(key(v), canon);
/** Only the FIRST word is standardised ("kharchaa 200 chai" -> "kharcha 200 chai"); the rest of the sentence is returned exactly as said. */
export function canonLead(text: string): string {
  const m = /^[\p{L}\p{M}]+/u.exec(text);
  if (!m) return text;
  const c = LEAD_MAP.get(key(m[0]));
  return c && c !== m[0] ? c + text.slice(m[0].length) : text;
}

// ---------------------------------------------------------------- stock names and app names

// symbol, then every way Boss may say the company ("|" separates names; multi-word names are fine)
const STOCKS: [string, string][] = [
  ['reliance', 'reliance|relience|relaince|reliance industries|रिलायंस|रिलायन्स'], ['tcs', 'tcs|टीसीएस|टाटा कंसल्टेंसी'], ['infy', 'infy|infosys|इन्फोसिस|इंफोसिस'],
  ['hdfcbank', 'hdfc bank|hdfcbank|एचडीएफसी बैंक|एचडीएफसी'], ['icicibank', 'icici bank|icicibank|आईसीआईसीआई बैंक|आईसीआईसीआई'], ['sbin', 'sbi|sbin|state bank|state bank of india|स्टेट बैंक|एसबीआई'],
  ['itc', 'itc|आईटीसी'], ['wipro', 'wipro|विप्रो'], ['bhartiartl', 'airtel|bharti airtel|एयरटेल|भारती एयरटेल'], ['kotakbank', 'kotak|kotak bank|kotak mahindra|कोटक'],
  ['axisbank', 'axis bank|axisbank|एक्सिस बैंक'], ['maruti', 'maruti suzuki|maruti|मारुति'], ['lt', 'l&t|larsen|larsen and toubro|एलएंडटी'],
  ['hindunilvr', 'hul|hindustan unilever|हिंदुस्तान यूनिलीवर'], ['bajfinance', 'bajaj finance|bajfinance|बजाज फाइनेंस'], ['asianpaint', 'asian paints|asian paint|एशियन पेंट्स'],
  ['titan', 'titan|टाइटन'], ['ongc', 'ongc|ओएनजीसी'], ['ntpc', 'ntpc|एनटीपीसी'], ['coalindia', 'coal india|कोल इंडिया'], ['powergrid', 'power grid|पावर ग्रिड'],
  ['hcltech', 'hcl tech|hcltech|एचसीएल'], ['sunpharma', 'sun pharma|सन फार्मा'], ['zomato', 'zomato|जोमैटो|ज़ोमैटो'], ['paytm', 'paytm|पेटीएम'], ['yesbank', 'yes bank|यस बैंक'],
  ['tatamotors', 'tata motors|tatamotors|टाटा मोटर्स'], ['tatasteel', 'tata steel|tatasteel|टाटा स्टील'], ['tatapower', 'tata power|टाटा पावर'],
  ['adanient', 'adani enterprises|अडानी एंटरप्राइजेज'], ['adaniports', 'adani ports|अडानी पोर्ट्स'], ['indigo', 'indigo|इंडिगो'], ['irctc', 'irctc|आईआरसीटीसी'], ['lici', 'lic|एलआईसी'],
  ['pnb', 'pnb|punjab national bank|पीएनबी'], ['bankbaroda', 'bank of baroda|bank baroda|बैंक ऑफ बड़ौदा'], ['jswsteel', 'jsw steel|जेएसडब्ल्यू स्टील'], ['hindalco', 'hindalco|हिंडाल्को'],
  ['bpcl', 'bpcl|बीपीसीएल'], ['nestleind', 'nestle|nestle india|नेस्ले'], ['britannia', 'britannia|ब्रिटानिया'], ['dmart', 'dmart|d mart|डीमार्ट'], ['vedl', 'vedanta|वेदांता'],
];
const STOCK_RULES: [RegExp, string][] = [];
{
  const flat: [string, string][] = [];
  for (const [sym, names] of STOCKS) for (const n of names.split('|')) flat.push([key(n), sym]);
  flat.sort((a, b) => b[0].length - a[0].length); // longest name first: "state bank of india" before "state bank"
  for (const [n, sym] of flat) {
    const body = esc(n).replace(/ /g, '\\s+');
    const ascii = /^[\x00-\x7f]+$/.test(n);
    STOCK_RULES.push([new RegExp(ascii ? `(?<![\\p{L}\\p{M}\\p{N}&])${body}(?![\\p{L}\\p{M}\\p{N}&])` : `(?<![\\p{L}\\p{M}])${body}(?![\\p{L}\\p{M}])`, 'giu'), sym]);
  }
}
/** "state bank ka bhav" -> "sbin ka bhav", "रिलायंस का भाव" -> "reliance का भाव". Other text is left as it is. */
export function aliasStocks(text: string): string {
  let out = nfc(text);
  for (const [re, sym] of STOCK_RULES) out = out.replace(re, sym);
  return out;
}

const APPS: Record<string, string> = {
  WhatsApp: 'whatsapp|watsapp|whatsap|whtsapp|whatsup|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप|वाट्सएप', YouTube: 'youtube|utube|yutube|यूट्यूब', Instagram: 'instagram|insta|इंस्टाग्राम|इंस्टा',
  Facebook: 'facebook|fb|फेसबुक', Telegram: 'telegram|टेलीग्राम', Chrome: 'chrome|क्रोम', Gmail: 'gmail|जीमेल', Maps: 'maps|मैप्स|गूगल मैप्स', Camera: 'camera|कैमरा',
  Gallery: 'gallery|गैलरी', Settings: 'settings|सेटिंग्स|सेटिंग', Spotify: 'spotify|स्पॉटिफाई', Paytm: 'paytm|पेटीएम', PhonePe: 'phonepe|phone pe|फोनपे', 'Google Pay': 'gpay|google pay|गूगल पे',
  Calculator: 'calculator|कैलकुलेटर', Clock: 'clock|घड़ी', Contacts: 'contacts|कॉन्टैक्ट्स', Phone: 'dialer|डायलर', Messages: 'messages|मैसेज', Photos: 'photos|फोटोज़',
  'Play Store': 'playstore|play store|प्ले स्टोर', Netflix: 'netflix|नेटफ्लिक्स', Snapchat: 'snapchat|स्नैपचैट', Twitter: 'twitter|ट्विटर', Zoom: 'zoom|ज़ूम',
};
const APP_ALIAS = new Map<string, string>();
const APP_CANON = new Map<string, string>(); // lower-case canonical -> canonical
for (const [canon, vs] of Object.entries(APPS)) {
  APP_CANON.set(canon.toLowerCase(), canon);
  for (const v of vs.split('|')) APP_ALIAS.set(key(v), canon);
}
/** What Boss said for an app -> the name the phone understands. A correctly spelt Roman name is passed through exactly as said ("whatsapp" stays "whatsapp"). */
export function canonicalApp(name: string): string {
  const raw = name.trim();
  const n = key(raw.replace(/\s+/g, ' '));
  if (/^[a-z ]+$/.test(n) && APP_CANON.has(n)) return raw;
  const hit = APP_ALIAS.get(n);
  if (hit) return hit;
  if (/^[a-z]{5,}$/.test(n)) {
    const squeezed = n.replace(/(.)\1+$/, '$1'); // "Spotifyy"
    if (APP_CANON.has(squeezed)) return APP_CANON.get(squeezed)!;
    for (const [low, canon] of APP_CANON) if (!low.includes(' ') && Math.abs(low.length - n.length) <= 1 && editDistance(n, low) <= 1) return canon;
  }
  return raw;
}

/** Everything the shortcut matchers need in one go: stock names -> symbols, Devanagari commands -> Roman, standard spellings. */
export function normalizeForMatch(text: string): string {
  return canonicalHinglish(romanizeCommands(aliasStocks(text))).replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- which language is this?

const SCRIPTS: [RegExp, LangCode][] = [
  [/[ঀ-৿]/, 'bn'], [/[਀-੿]/, 'pa'], [/[઀-૿]/, 'gu'], [/[଀-୿]/, 'or'], [/[஀-௿]/, 'ta'],
  [/[ఀ-౿]/, 'te'], [/[ಀ-೿]/, 'kn'], [/[ഀ-ൿ]/, 'ml'], [/[؀-ۿݐ-ݿ]/, 'ur'], [/[ऀ-ॿ]/, 'hi'],
];
const DEV_MARKERS: Record<'mr' | 'bho' | 'ne', Set<string>> = {
  mr: wordSet('आहे आहेत काय मला तुला तुम्ही आम्ही माझे माझा माझी करायचे करायचं नाही नको झाले झाला होते होता कुठे केव्हा कसे कसा कशी'),
  bho: wordSet('बा बाड़े बानी बाटे हमार हमरा हमके कइसन कइसे रउआ रउरा तोहार तोहरा बाड़ू बाड़ी जाइब करब कइल गइल ओकर इहाँ उहाँ'),
  ne: wordSet('तपाईं तपाई हुन्छ गर्नुहोस् गर्नु मलाई छैन छन् हामी'),
};
const EN_WORDS = wordSet('the is are was were my your what when where why how who which can could would should you i it this that of for with and or not please show tell open set add remind call send time today tomorrow yesterday now will have has had get give want need price news weather balance message email mail');
const HI_WORDS = wordSet('hai hain hoon hu hun tha thi kya kyun kyu kab kaise kaun kahan kitna kitne kitni mera meri mere mujhe mujhko tum tumhe aap apna hum yeh ye woh wo ka ki ke ko se mein pe par aur bhi nahi nahin haan ji kal aaj abhi subah shaam raat dopahar baje karo kar kardo karna kiya kijiye dijiye dena lena chalu band kholo khol dikhao batao bata sunao yaar boss bhai acha accha theek thik chahiye hoga rahe raha rahi gaya gayi liya diya ghar paisa paise kharcha bhav yaad dilana uthna jao aao ruk chalo bhejo bhej toh yahan wahan abhi bahut thoda zyada kaam');
const ROMAN_REGIONAL: Record<string, Set<string>> = {
  pa: wordSet('ae oye ohnu sadda tuada tuhada tuhanu tuhadi kardi karda tusi tussi kithe kida kiddan paaji paji veere sanu mainu menu tenu kihda hega haiga ni kive kidda changa vadhiya'),
  bho: wordSet('hamar hamra hamro kaisan baa baani raur rauwa raua tohar tohra jaib baade'),
  bn: wordSet('ami tumi kemon acho achi ache bhalo kothay keno amar tomar korbo korchi hobe jabo khabo'),
  mr: wordSet('mala tula tumhi amhi ahe aahe ahet kay kuthe majhe majha mazi maza khup karaycha kasa kashi'),
  gu: wordSet('kem cho majama maru tamaru mane saru tame ame'),
  ta: wordSet('vanakkam enna eppadi irukkinga irukken nalama romba nandri sollunga venum'),
  te: wordSet('ela unnaru baagunnara namaskaram emi cheppandi unnanu telusu kavali'),
  kn: wordSet('hegiddira chennagide yenu namaskara beku gottilla'),
  ml: wordSet('sukhamano entha namaskaram venam parayoo aano'),
};

/** A guess of the language of one message, from its script and from marker words. roman = written in Latin letters. */
export function detectLang(text: string): { lang: LangCode; roman: boolean } {
  const t = nfc(text);
  const words = t.match(/[\p{L}\p{M}]+/gu) ?? [];
  const scriptWords = new Map<LangCode, number>();
  let latin = 0;
  for (const w of words) {
    const sc = SCRIPTS.find(([re]) => re.test(w));
    if (sc) scriptWords.set(sc[1], (scriptWords.get(sc[1]) ?? 0) + 1); else if (/[A-Za-z]/.test(w)) latin++;
  }
  let best: LangCode | null = null, bestN = 0;
  for (const [l, n] of scriptWords) if (n > bestN) { best = l; bestN = n; }
  if (best && bestN >= latin) {
    if (best === 'hi') {
      const ws = words.map(key);
      let pick: LangCode = 'hi', top = 0;
      for (const l of ['mr', 'bho', 'ne'] as const) { const n = ws.filter((w) => DEV_MARKERS[l].has(w)).length; if (n > top) { top = n; pick = l; } }
      return { lang: pick, roman: false };
    }
    return { lang: best, roman: false };
  }
  const toks = (t.toLowerCase().match(/[a-z']+/g) ?? []) as string[];
  let en = 0, hi = 0;
  const reg: Record<string, number> = {};
  for (const w of toks) {
    if (EN_WORDS.has(w)) en++;
    if (HI_WORDS.has(w)) hi++;
    for (const [l, set] of Object.entries(ROMAN_REGIONAL)) if (set.has(w)) reg[l] = (reg[l] ?? 0) + 2;
  }
  let rl = '', rn = 0;
  for (const [l, n] of Object.entries(reg)) if (n > rn) { rl = l; rn = n; }
  if (rl && rn >= 2 && rn > hi) return { lang: rl as LangCode, roman: true };
  if (hi > 0 && hi >= en) return { lang: 'hinglish', roman: true };
  return { lang: 'en', roman: true };
}

/** One line for the AI prompt: which language Boss is writing in right now, and that the reply should use it. */
export function langHint(text: string): string {
  const { lang, roman } = detectLang(text);
  const name = LANG_NAME[lang];
  if (lang === 'en') return 'LANGUAGE NOW: Boss is writing in English. Reply in English.';
  if (lang === 'hinglish') return 'LANGUAGE NOW: Boss is writing in Hinglish (Hindi in Roman letters). Reply in the same Hinglish.';
  if (lang === 'hi') return 'LANGUAGE NOW: Boss is writing in Hindi (Devanagari). Reply in Hindi.';
  return `LANGUAGE NOW: Boss is writing in ${name} (${roman ? 'Roman letters' : 'its own script'}). Reply in ${name}${roman ? ' in the same Roman spelling' : ' in its own script'}; tool names, app names and numbers stay as they are.`;
}

// ---------------------------------------------------------------- words that mean the same (memory search)

const SYN_GROUPS: string[] = [
  'kharcha kharch kharche expense expenses spending spent खर्च खर्चा ख़र्च',
  'paise paisa money पैसे पैसा rupaye rupees',
  'mummy maa mom mother mama मम्मी माँ मां मम्मा',
  'papa pitaji dad father पापा पिताजी',
  'birthday bday janamdin janmadin janamdiwas जन्मदिन',
  'reminder remind yaad yaaddasht रिमाइंडर याद',
  'dawai dawa medicine medicines tablet दवाई दवा',
  'doctor dr daktar डॉक्टर',
  'salary tankhwah tankhah vetan pagar तनख्वाह वेतन',
  'bijli electricity बिजली',
  'kiraya rent किराया',
  'udhar udhaar loan karz उधार कर्ज',
  'nashta breakfast नाश्ता',
  'khana food lunch dinner खाना',
  'ghar home house घर',
  'gaadi gadi car bike vehicle गाड़ी',
  'dost friend yaar दोस्त',
  'behen bahan sister बहन',
  'bhai brother भाई',
  'patni biwi wife पत्नी बीवी',
  'shaadi wedding marriage शादी',
  'password pin पासवर्ड',
  'pata address पता',
  'phone mobile number नंबर फोन मोबाइल',
  'office daftar दफ्तर ऑफिस',
  'meeting meetings मीटिंग',
  'bachpan childhood बचपन',
];
const SYN = new Map<string, string[]>();
for (const g of SYN_GROUPS) {
  const ws = g.split(' ').map(key);
  for (const w of ws) SYN.set(w, [...(SYN.get(w) ?? []), ...ws.filter((x) => x !== w)]);
}
/** The search words plus words that mean the same ("mummy" -> maa, mom, मम्मी). Taken in turns, so one long group cannot push out the next word's synonyms. */
export function expandSearchTokens(tokens: string[], max = 24): string[] {
  const out: string[] = [];
  const add = (x: string) => { if (x && !out.includes(x)) out.push(x); };
  for (const t of tokens) add(t);
  const lists = tokens.map((t) => (SYN.get(key(t)) ?? []).filter((x) => !tokens.includes(x)));
  for (let i = 0; out.length < max; i++) {
    let more = false;
    for (const l of lists) if (i < l.length) { more = true; if (out.length < max) add(l[i]); }
    if (!more) break;
  }
  return out.slice(0, max);
}
