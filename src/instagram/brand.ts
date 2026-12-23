// v5.18 Daily Instagram: what the page is about. Taken from the Scaleara website (services, process, tone) so captions match the brand.
// Boss can replace the text any time with "/igdaily brand <text>", or give the live site address with "/igdaily site <https link>" (KIRA reads it once a day).
// All of this is Boss's own text. The caption call that uses it has no tools.

export const DEFAULT_SITE = 'https://www.scaleara.in';

export const DEFAULT_BRAND = `ScaleAra (Instagram @scaleara, website scaleara.in). Tagline: "Grow your brand everywhere it sells." One team for website, social media, marketplaces and shop, for Indian shops and small or growing brands, online and offline.
Services: (1) Websites: business and portfolio sites, landing pages, online stores. (2) Social media: Instagram and Facebook planning, design, posting and comment replies. (3) Marketplaces: Amazon, Flipkart and Meesho seller account and GST setup, listings, photos, keywords. (4) NFC tags: tap-to-open tags and counter standees that open a website, Instagram, WhatsApp or Google reviews, no app needed on most modern phones. (5) Shop solutions: signage and branding, QR and payment standees, display and packaging (physical work depends on location; digital work is anywhere in India).
Packages (one-time, from the website): NFC tag from Rs 999; Demo Rs 1,999 (one static page); Starter Rs 7,999 (one website, up to 5 pages, basic SEO); Growth Rs 12,999 (up to 3 websites, social media management, marketplace setup, monthly report); Ultra Rs 19,999 (up to 5 websites, advanced SEO, priority support); Custom Rs 29,999 (scope-based, adds signage and standees). Mention a price only exactly as listed here, and rarely.
Process: Talk (short call or WhatsApp) -> Plan (scope, timeline and price, no hidden charges) -> Build (progress shared) -> Launch and support. Website delivery is typically 1 to 2 weeks after content is received. Reply within 24 hours. "You own it": domain, pages and accounts stay in the client's name.
Contact: WhatsApp message; the link is in the bio.
Tone: plain, simple, friendly Hinglish. No jargon, no hype. Never invent client names, testimonials, results or numbers: the website has no real reviews yet.`;

export interface Pillar { id: string; title: string; angle: string; query: string; tags: string[]; fallback: string[] }

// Rotates every day and every slot, so the page never posts the same kind of thing twice in a row.
export const PILLARS: Pillar[] = [
  {
    id: 'website', title: 'Website designing', query: 'website design tips for small business hindi',
    angle: 'Website design for small businesses: what makes a site get calls and orders (speed, mobile view, clear offer, WhatsApp button, trust), common mistakes, before/after thinking.',
    tags: ['#WebsiteDesign', '#WebDesignIndia', '#SmallBusinessIndia', '#WebsiteTips', '#Scaleara'],
    fallback: [
      'Website sirf dikhne ke liye nahi, call aur order lane ke liye hoti hai.\n\nTeen cheezein check karo: mobile par fast khulti hai? Aap kya bechte ho pehli screen par dikhta hai? WhatsApp ya Call button saaf dikhta hai?\n\nAapki website in teeno mein pass hai?',
      'Customer aapki website par 5 second rukta hai. Us waqt usse kya dikhta hai?\n\nSaaf headline, ek simple offer aur ek button. Baaki sab uske baad.\n\nApni website ka pehla screen dekho aur khud se poocho: kya ye 5 second mein samajh aata hai?',
      'Slow website = jaata hua customer.\n\nBadi photos, bhaari plugins aur purani hosting sabse badi wajah hoti hain. Thoda cleanup aur site tez ho jaati hai.\n\nAapki site kitne second mein khulti hai? Check karke batao.',
    ],
  },
  {
    id: 'marketing', title: 'Social media marketing', query: 'instagram marketing tips for small business hindi',
    angle: 'Social media marketing for small brands: consistent posting, hooks, reels vs posts, replying to comments, simple content calendar, what to post when you have no time.',
    tags: ['#SocialMediaMarketing', '#InstagramTips', '#ContentCreation', '#DigitalMarketingIndia', '#Scaleara'],
    fallback: [
      'Roz post karna zaroori nahi, regular post karna zaroori hai.\n\nHafte mein 3 posts + 1 reel, ek fixed time par. Itna bhi ho jaye to page zinda dikhta hai aur log bharosa karte hain.\n\nAapka page abhi kitni baar post karta hai?',
      'Reel ki pehli line decide karti hai ki log ruke ya scroll kar jaye.\n\n"Ye galti mat karo" ya "Ye 3 cheezein try karo" jaise hook se shuru karo. Phir seedha kaam ki baat.\n\nAapki last reel ka hook kya tha?',
      'Comments ka jawab dena free marketing hai.\n\nJo customer comment karta hai wo interested hota hai. Do line ka reply usse DM ya WhatsApp tak le aata hai.\n\nKya aap apne comments ka reply dete ho?',
    ],
  },
  {
    id: 'brand', title: 'Brand building', query: 'brand building tips hindi small business',
    angle: 'Brand building for small businesses: consistent logo/colors/voice, one clear promise, packaging and look, trust signals, being memorable not just visible.',
    tags: ['#BrandBuilding', '#BrandingTips', '#BrandIdentity', '#BusinessGrowthIndia', '#Scaleara'],
    fallback: [
      'Brand sirf logo nahi hota.\n\nColour, bhasha, packaging aur jawab dene ka tareeka, sab milkar brand banta hai. Jab sab jagah same dikhe tab log yaad rakhte hain.\n\nAapke brand ke 3 colours kaun se hain? Turant bata sakte ho?',
      'Log product nahi, bharosa kharidte hain.\n\nSaaf photo, same style ki posts aur time par jawab. Ye chhoti cheezein brand ko bada dikhati hain.\n\nAaj apni profile ek naye customer ki nazar se dekho.',
      'Ek line mein batao: aap kya karte ho aur kiske liye?\n\nAgar ye ek line saaf nahi hai to customer ko bhi saaf nahi hogi. Brand ki shuruaat yahin se hoti hai.',
    ],
  },
  {
    id: 'marketplace', title: 'Marketplace growth', query: 'amazon flipkart meesho seller tips hindi',
    angle: 'Selling on Amazon, Flipkart and Meesho: seller account and GST setup, good product photos, titles and keywords, listing quality. Practical beginner tips only, no income claims.',
    tags: ['#AmazonSeller', '#FlipkartSeller', '#MeeshoSeller', '#OnlineSellingIndia', '#Scaleara'],
    fallback: [
      'Marketplace par product bikne ke liye 3 cheezein chahiye: saaf photo, sahi title aur sahi keywords.\n\nAdhi listings sirf isliye nahi bikti kyunki customer unhe search mein dhoondh hi nahi pata.\n\nAapki listing ka title kaisa hai?',
      'Amazon, Flipkart ya Meesho par seller banna aasan hai, listing sahi banana asli kaam hai.\n\nAccount aur GST setup ek baar sahi ho jaye to baaki kaam tez hota hai. Hum ye poora setup karte hain.',
      'Product ki pehli photo hi decide karti hai ki customer click karega ya nahi.\n\nSaaf background, achhi roshni aur product poora dikhna chahiye. Yehi sabse sasta upgrade hai.',
    ],
  },
  {
    id: 'shop', title: 'Shop branding and signage', query: 'shop branding signage ideas',
    angle: 'Physical shop branding: signage, QR and payment standees, NFC tap tags that open Instagram, WhatsApp or Google reviews, display, packaging; how a shop looks from the street and at the counter; small upgrades that make customers trust a shop.',
    tags: ['#ShopBranding', '#Signage', '#RetailDisplay', '#LocalBusinessIndia', '#Scaleara'],
    fallback: [
      'Dukaan ka board door se padha ja sake, tabhi customer andar aata hai.\n\nSaaf naam, bada size aur raat mein bhi dikhne wali light. Signage chhoti cheez nahi, pehla sales-man hai.',
      'Counter par QR standee lagao aur payment ka jhanjhat khatam.\n\nCustomer ko dhoondhna na pade, sab saamne dikhe. Chhota sa change, badi suvidha.',
      'Packaging bhi marketing hai.\n\nJab customer ghar jaakar dabba kholta hai tab aapka brand uske haath mein hota hai. Wahi yaad rehta hai.',
    ],
  },
  {
    id: 'story', title: 'Brand stories and behind the scenes', query: 'small brand growth story behind the scenes',
    angle: 'Behind the scenes and mistakes-we-see stories from agency work: how a project goes from talk to launch, what small owners usually get wrong, lessons. Never name or invent clients, numbers or results.',
    tags: ['#BehindTheScenes', '#BrandStory', '#AgencyLife', '#BusinessTips', '#Scaleara'],
    fallback: [
      'Hamare kaam ka tareeka simple hai: Baat, Plan, Build, Launch.\n\nPehle aapka business samajhte hain, phir scope, timeline aur price ek simple plan mein bhejte hain. Koi chhupa charge nahi.\n\nKya aap bhi apne brand ko grow karna chahte ho?',
      'Sabse badi galti jo chhote business karte hain: sab kuch ek saath shuru kar dena.\n\nPehle ek cheez achhe se karo: website ya Instagram ya marketplace. Jab wo chal jaye tab agli. Growth ek plan se aati hai.',
      'Behind the scenes: ek naya project shuru hone se pehle hum teen sawal poochte hain. Kya bechna hai, kisko bechna hai, aur kahan bechna hai.\n\nIn teen jawabon se poora plan nikalta hai.',
    ],
  },
];

// v5.24: two pillars that are NOT in the daily rotation. They are used only while they are true: a lucky draw is open, or something on the website changed (src/instagram/sitelive.ts).
export const LUCKY_PILLAR: Pillar = {
  id: 'luckydraw', title: 'Weekly lucky draw (free demo)', query: 'instagram giveaway ideas small business hindi',
  angle: "Promote ScaleAra's weekly FREE lucky draw: one winner every week gets a free demo service. How to enter: follow the page, like and comment on the lucky draw reel, then fill the free entry form on the website (link in bio). Use ONLY the facts in WEBSITE LIVE NOW (prize, closing time, last winner). Entry is free, no purchase needed. Never promise that anyone will win.",
  tags: ['#LuckyDraw', '#FreeDemo', '#GiveawayIndia', '#SmallBusinessIndia', '#Scaleara'],
  fallback: [
    'Is hafte ek winner ko ScaleAra ka FREE demo milega.\n\nPage follow karo, reel like aur comment karo, phir website par free entry form bharo. Link bio mein hai. Entry bilkul free hai.',
    'Free demo jeetna hai? Teen kaam: follow, like aur comment. Phir website par ek chhota form.\n\nHar hafte ek winner chuna jata hai. Link bio mein.',
  ],
};
export const SITE_PILLAR: Pillar = {
  id: 'site', title: 'Live on our website', query: 'website launch offer small business hindi',
  angle: 'Tell people what is live on the ScaleAra website right now (a running offer, plans, new client reviews, new work, the weekly lucky draw). Use ONLY the facts in WEBSITE LIVE NOW. Be specific about ONE thing, and end by pointing to the link in bio.',
  tags: ['#WebsiteOffer', '#SmallBusinessIndia', '#DigitalIndia', '#BusinessGrowthIndia', '#Scaleara'],
  fallback: [
    'Hamari website par abhi ek naya offer chal raha hai.\n\nPlans, kaam aur offer ek jagah dekhne ke liye bio ka link kholo.',
    'Website par naya kya hai? Plans, hamare kaam aur is hafte ka free demo lucky draw.\n\nSab ek jagah, link bio mein.',
  ],
};
export const extraPillar = (id: string): Pillar | null => (id === 'luckydraw' ? LUCKY_PILLAR : id === 'site' ? SITE_PILLAR : null);
/** Added to the caption of every lucky draw post (Instagram's promotion rules: official rules + the release/non-sponsorship line). */
export const LUCKY_TAIL = 'Free entry, no purchase needed. Rules: scaleara.in/lucky-draw. Not sponsored, endorsed or administered by, or associated with, Instagram.';
export const isLuckyNote = (note: string): boolean => /lucky[\s-]*draw|free demo/i.test(note);

export const CTAS = [
  'Apne brand ke liye plan chahiye? WhatsApp par message karo, 24 ghante mein reply.',
  'Website, social media ya marketplace: kahan se shuru karein? Hume WhatsApp karo.',
  'Free baat karni hai? Bio ke WhatsApp link par ek message bhejo.',
];

export const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const pillarFor = (day: string, slotIndex: number): Pillar => PILLARS[(dayNumber(day) + slotIndex) % PILLARS.length];
