# Hafte ka FREE-demo Lucky Draw (v5.24)

Website (Scaleara) entry aur winners sambhalti hai. KIRA Instagram ka kaam karti hai: comments check, winner chunna, Telegram par batana, reel ke idea.

## Kaise chalta hai

1. Tum (ya KIRA) hafte ki **lucky draw reel** post karte ho. Reel par bolte ho: follow, like, comment, phir website par form (link bio mein).
2. Log `scaleara.in/lucky-draw` par form bharte hain: naam, phone, Instagram username, business, kya chahiye. Entry database mein jaati hai **aur lead ban kar** `/admin` mein bhi dikhti hai.
3. Draw Sunday raat 8:00 baje (IST) band hota hai (admin mein badal sakte ho).
4. KIRA (agar `/lucky on` hai) reel ke saare comments padhti hai, website ko batati hai kis entry ne sach mein comment kiya, phir website ko bolti hai "ek winner chuno". Website computer-random se ek chunti hai, `/lucky-draw` par dikhati hai (chhota naam + chhupa hua username) aur tumhe email jaata hai. KIRA tumhe Telegram par winner ka phone + WhatsApp link bhejti hai.
5. Tum winner ki profile kholkar dekhte ho ki wo @scaleara ko follow karta hai. Galat ho to Telegram ka "Redraw" button (ya website admin).
6. Agar KIRA band hai ya fail hui, to 6 ghante baad **website khud** draw kar leti hai (admin mein band kar sakte ho). Kaun bhi ho, ek draw sirf ek baar hota hai.

**Zaroori sach:** Instagram ka official API sirf *comments* deta hai (kisne comment kiya). *Likes* aur *followers ki list* app ko nahi milti. Isliye: comment = KIRA se verify, follow/like = entry bharne wale ki apni tick + winner ki profile tum khud dekhte ho. Comment sirf reel par hona chahiye (kisi comment ka reply nahi). 1250 se zyada comments hon to KIRA verify nahi karti, 3 ghante wait karke self-declared entries se draw karti hai.

## Ek baar ka setup (is order mein)

### 1. Secret banao (website aur KIRA dono mein SAME value)
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Jo 64 akshar ka text aaye use copy karo. (Mac/Linux par `openssl rand -hex 32` bhi chalta hai.) Kahin share mat karo.

### 2. Website (scaleara-main folder)
```bash
npm install
npm run db:draw          # naye tables (draws, draw_entries). Do baar chalao to bhi koi nuksaan nahi
npm run secret:kira      # jab maange, upar wala secret paste karo
npm run deploy
```
Phir `https://scaleara.in/admin/luckydraw` kholo: inaam ka text, band hone ka din/samay, aur reel ka link. Check: `https://scaleara.in/lucky-draw` khulna chahiye.

### 3. KIRA (kira-main folder)
```bash
npm install
npx wrangler secret put SCALEARA_KEY     # wahi secret paste karo
npm test                                  # 589+ test pass hone chahiye
npx wrangler deploy
```
Optional: website ka address alag ho to `npx wrangler secret put SCALEARA_URL` (seedha `https://scaleara.in`, `www` ke bina: `www` redirect karta hai aur redirect mein secret kat jaata hai, isliye KIRA redirect follow nahi karti).

### 4. Chalu karo
Telegram: `/lucky` (haal dekho), phir `/lucky on`. Ya dashboard > Instagram > **Lucky draw** > "Chalu karo".

## Har hafte ka kaam (2 minute)
- Dashboard > Instagram > Lucky draw > **Lucky draw reel banao** (ya Telegram `/lucky reel banao`). KIRA reel banati hai, tum dekhkar post karte ho. Caption mein rules ki line apne-aap judti hai.
- Reel post hone ke baad uska link bhejo: `/lucky reel https://www.instagram.com/reel/...` (ya website admin mein paste karo). Link na bhejo to KIRA "lucky draw" likhe caption wali taaza reel khud dhoondhti hai.
- Reel par ek pinned comment lagao: "Follow + Like + Comment DEMO, phir website par form. Link bio mein."
- Winner aane par Telegram message dekho, profile check karo, WhatsApp karo, **Winner card banao** dabao (photo banti hai, post tum khud karte ho).

## Telegram commands
`/lucky` haal | `/lucky on|off` | `/lucky now` (band ho chuka draw abhi chalao) | `/lucky redraw` | `/lucky reel <link>` | `/lucky reel banao` | `/lucky card`. Sab Boss ke apne hain, AI inhe nahi chala sakta, aur ye tool nahi hain.

## Website ki live baatein reels mein (naya)
KIRA har kuch der mein `GET /api/kira/site` se padhti hai ki website par abhi kya chal raha hai (sale, plans aur price, naye reviews, naya kaam, is hafte ka lucky draw). Ye "WEBSITE LIVE NOW" block reel likhne wale ko milta hai:
- Lucky draw khula ho to roz ki pehli reel ke liye lucky draw pillar (har ~30 ghante mein ek baar).
- Website par kuch badla ho (nayi sale, price, review, kaam, winner) to "site" pillar (din mein ek baar).
- Baaki reels mein bhi context milta hai, par sirf tab use hota hai jab topic website ka ho. Kuch naya na ho to normal rotation hi chalta hai. Website connect na ho to bhi sab pehle jaisa chalta hai.

## Reel ka poora idea: "Raju bhaiya ka FREE demo" (30 se 35 second, Hinglish)
**Hook (0-3 s):** Raju bhaiya dukaan par pareshan, mobile mein dekhte hue. Screen: "Dukaan achhi hai. Online koi dhundh nahi paata."
**Scene 2 (3-8 s):** Ara (ScaleAra ka guide) aata hai: "Hafte mein ek FREE demo jeet sakte ho." Screen: "Har hafte 1 winner = FREE demo".
**Scene 3 (8-22 s), 4 steps ek ek karke:** 1 Page follow karo. 2 Is reel ko like karo. 3 Comment karo: DEMO aur business ka naam. 4 Website par free form bharo (link bio mein). Har step par bada number + tick.
**Scene 4 (22-28 s):** Raju form bharta hai, phone par "Entry done". Ara: "Winner computer se random chuna jaata hai, website par dikhta hai."
**End (28-35 s):** "Entry bilkul FREE. Link bio mein." + chhota text: "Instagram se koi sambandh nahi."
**Caption:** "Is hafte ek winner ko ScaleAra ka FREE demo milega. 1 Follow 2 Like 3 Comment DEMO 4 Website par form (link bio). Entry free. Rules: scaleara.in/lucky-draw. Not sponsored, endorsed or administered by, or associated with, Instagram." (KIRA ye line khud jodti hai.)
**Hashtags:** #LuckyDraw #FreeDemo #GiveawayIndia #SmallBusinessIndia #Scaleara
**Story ke liye:** reel share karke "Link" sticker (scaleara.in/lucky-draw) + "Countdown" sticker (Sunday 8 pm).

**KIRA ke "Reel banao" box mein paste karne wala prompt:**
```
WEEKLY LUCKY DRAW REEL for ScaleAra, 30-35 second Hinglish story reel. Characters: Raju bhaiya (shop owner) and Ara (ScaleAra guide).
Offer: every week ONE person wins a FREE demo service from ScaleAra. Entry is FREE, no purchase needed. This draw closes Sunday 8:00 pm IST.
Steps in this order: 1) Follow the page 2) Like this reel 3) Comment DEMO and your business name 4) Fill the free entry form on the website (link in bio) with the same Instagram username.
Story: Raju is worried nobody finds his shop online. Ara shows the free demo lucky draw and the 4 steps. Raju does them on his phone. Ara: the winner is picked by computer at random and shown on the website.
Last scene on screen: "Free entry. Link in bio". Never promise anyone will win. Never show a winner or number of entries. The reel note must contain the words "Lucky draw".
```
(Dashboard ka "Lucky draw reel banao" button yehi prompt apne-aap bana deta hai, inaam aur closing samay ke saath.)

**AI video tool (Veo, Runway etc.) ke liye alag prompt:** "Vertical 9:16, 30 seconds, warm cinematic style, Indian small shop owner in a Lucknow-style market shop looking worried at his phone, a friendly animated guide character appears, bold on-screen text in Hinglish showing four steps Follow, Like, Comment, Form, ending on a phone screen with a green tick, no brand logos of other companies, no real person's face."

## Rules aur kanoon (zaroor padho)
- Instagram ke promotion guidelines: official rules/terms dikhao, har entrant se Instagram ko "release" dilao, aur likho ki promotion Instagram se sponsored/endorsed/administered/associated nahi hai. Follow-to-enter ki ijaazat hai. Ye sab `/lucky-draw` ke Rules mein aur caption ki line mein pehle se hai.
- Entry bilkul free rakho. **Kisi bhi tarah ki kharid ya paisa shart mat banao** (tab ye lottery/gambling ke daayre mein aa sakta hai).
- Bharat mein lucky draw ke kanoon rajya ke hisaab se alag hain (Prize Competition Act, Public Gambling Act aur rajya ke kanoon; Tamil Nadu mein lucky draw par pabandi ki khabar hai). Rules mein "jahan kanoon se mana ho wahan nahi" likha hai. Pakka karne ke liye ek baar kisi vakeel se rules aur is process ko check karwao. Ye legal salah nahi hai.
- Entry ka data (phone, naam) sirf draw aur sampark ke liye hai. Privacy page mein bhi likho aur kisi ke kehne par delete karo.

## Is se paisa kaise kamaoge
**1. Entries hi leads hain.** Har entry mein naam, phone, business aur zaroorat hai, aur consent bhi liya gaya hai. Sunday ke baad *sab* entries ko 48 ghante mein WhatsApp karo: "Is baar winner aur ko mila, aapke liye special: Demo sirf Rs 999 (ya Starter par 10 se 20 percent off), 3 din ke liye." Asli kamaayi haarne wale 90 se 99 percent logon se aati hai, winner se nahi. (Udaharan, andaaza hai, guarantee nahi: 40 entry/hafta aur 5 percent ne Starter Rs 7,999 liya = 2 sale = lagbhag Rs 16,000.)
**2. Winner ka demo = case study.** Demo par chhota "Demo by ScaleAra" rakho, delivery ke baad review aur post karne ki ijaazat maango (website ke Reviews tab mein jaata hai). Demo ko Starter/Growth mein upgrade ka offer do.
**3. Sponsor / co-prize.** Local brand ya hosting/domain wale se inaam ka hissa dilwao: "Is hafte ka draw X ke saath". Unhe tumhare numbers do: Instagram followers, har hafte ki entries (admin mein dikhti hain), website visitors (Cloudflare analytics). Pitch: "Rs ___ mein 1 hafte ka mention: reel mein, `/lucky-draw` page par aur winner post mein."
**4. Partner / affiliate programs** (turant jud sakte ho; sharten badalti rehti hain, join karne se pehle unke page par dekho):
- **Hostinger** affiliate program free hai; ek Oct 2026 ki padtaal ke mutabik commission 40% se shuru hota hai aur sales ke saath badhta hai. Referral program mein 20% commission aur 20% discount. Agency Partner Program ke liye unke hisaab se Hostinger par 10 se zyada websites host hone chahiye.
- **Razorpay Partner Program**: free, web agencies ke liye; clients ke transactions par fixed commission. Unke docs ke mutabik service partner ko payout ke liye kam se kam 3 merchants jodne padte hain.
- **Cashfree affiliate**: unke launch announcement ke mutabik referred merchant ke har transaction par 0.25% commission jab tak wo Cashfree use kare.
- **Shiprocket partner program**: ecommerce sellers ko refer karne par per-referral commission (tumhara Amazon/Flipkart/Meesho setup ka kaam isse mel khata hai).
Kaise: har ek par partner account banao, apne clients ko website banate waqt unka link do (payment gateway, hosting, shipping), aur website ke footer mein "Recommended tools (affiliate links)" likho (disclosure zaroori hai).
**5. Deal ka tareeka:** pehle numbers banao (4 se 6 hafte ka draw chalao, entries aur followers ka graph rakho), phir 3 line ka message bhejo: kaun ho, kitni audience hai (entries/hafte), tumhe kya chahiye (partner/affiliate manager ka direct contact ya custom commission). Chhote brand se shuru karo, bade programs mein "partner manager" ko email karo.

## Kuch ataka to
- `/lucky` mein "SCALEARA_KEY set nahi": KIRA ka secret nahi daala.
- "key mana kar di (403)": dono secret alag hain, dobara same daalo. "404": website par `KIRA_KEY` nahi daala ya deploy nahi hua.
- "reel ka link nahi mila": `/lucky reel <link>` bhejo.
- Dashboard par "Comment verify" 0: reel par kisi ne comment nahi kiya ya username form wale se alag hai. Admin mein entry par "Mark comment" dabake haath se verify kar sakte ho.

## v5.25: dashboard se settings aur entries
Instagram tab > Lucky draw mein inaam, band hone ka din/samay, entries ki list, Block / Wapas lo aur CSV. Website ka naya code bhi deploy hona chahiye (`/api/kira/manage`).
