# KIRA: roz ka Instagram autopilot (v5.18, auto media v5.19)

Switch ON karne ke baad KIRA roz **2 photo + 1 reel** apne-aap Instagram par post karti hai, **bina poochhe**. Tum sirf photo/reels bhejte raho, baaki KIRA karti hai: caption, hashtags, samay aur post.

## Kaise kaam karta hai
1. **Media bhejo (Telegram par KIRA bot ko):**
   - Reel: video seedha bhejo (khadi 9:16 best, 20 MB tak, 3 second se 15 minute).
   - Photo: photo ke caption mein `ig` likho, aage topic bhi likh sakte ho: `ig website ka naya design`. (Square ya 4:5 best; Instagram JPEG hi leta hai, isliye photo ko "file" ki jagah normal photo bhejo.)
   - Bahut saari photo ek saath bhejni ho to `/igin on` (1 ghante tak "ig" likhna zaroori nahi).
   - Telegram ke bina bhi: `/igpool add <https link .jpg/.mp4> <note>` ya dashboard > Instagram > "Roz ka auto-post" > "Link se jodo".
2. Ye sab **pool** mein jama hota hai (purani pehle). `/igpool` se dekho, `/igpool del <id>` se hatao.
3. Roz har post ke samay se **45 minute pehle** KIRA pool se agli photo/reel uthati hai aur caption likhti hai:
   - **Brand + website:** Scaleara ki website ke hisaab se (services, process, tone). Apne shabd: `/igdaily brand <text>`. Live website padhwani ho: `/igdaily site https://tumhari-site.com` (roz ek baar padhti hai).
   - **Media ke hisaab se:** photo ya reel ke preview frame ko AI dekhta hai, aur tumhara note (caption mein jo topic likha) sabse upar rehta hai.
   - **Topic rotation:** website designing, social media marketing, brand building, marketplace growth, shop branding, brand stories. Din aur slot ke hisaab se badalte hain.
   - **YouTube Shorts reference:** us topic ke abhi ke achhe chal rahe Shorts ke public titles aur tags dekhkar hook ka style aur hashtags (copy nahi). Roz topic par 1 search; YouTube jodi na ho ya quota khatam ho to YouTube ke free search suggestions, wo bhi na mile to bina reference.
   - AI sab busy ho to bhi post jaati hai (taiyaar plain captions).
4. Post ke samay par wahi purani, surakshit pipeline post karti hai (ek publish kabhi dobara nahi chalta, roz ki limit 25).

## Samay
Default (IST): photo **12:30** aur **9:00 PM**, reel **7:30 PM**. Har din ±8 minute ka farak (roz ek hi second par post robot jaisa lagta hai). Badalne ke liye: `/igdaily times photo 10am, 8:30pm`, `/igdaily times reel 7pm`, wapas default: `/igdaily times photo default`. Roz kitni: `/igdaily photos 2`, `/igdaily reels 1`.
Agar switch dopahar ko ON karo to us din ke beete hue samay ki post nahi hoti, agle slot se shuru.

## Commands
| Command | Kaam |
|---|---|
| `/igdaily` | haal: ON/OFF, aaj ka plan, pool |
| `/igdaily on` / `off` | autopilot chalu / band (Boss ka apna switch) |
| `/igdaily photos N`, `/igdaily reels N` | roz kitni (0-4 photo, 0-3 reel) |
| `/igdaily times photo ...`, `/igdaily times reel ...` | samay |
| `/igdaily now photo` / `reel` | abhi ek extra post |
| `/igdaily brand ...`, `/igdaily site ...` | caption ke liye brand text / website |
| `/igpool`, `/igpool add ...`, `/igpool del N` | pool |
| `/igin on` / `off` | photo bhejte waqt "ig" ki zaroorat nahi |

Dashboard > Instagram > **Roz ka auto-post** mein wahi sab (switch, pool, aaj ka plan, settings, "abhi post karo").

## Rokna / dekhna
- Har post ki caption ek silent message mein Telegram par aati hai (`📅 Instagram: ...`), live hote hi doosra message.
- Kisi taiyaar post ko rokna ho: dashboard > Instagram > Queue > Cancel (shuru hone se pehle tak).
- Pool khali ho to KIRA Telegram par batati hai aur 6 ghante tak intezaar karti hai; media aate hi agle 5 minute mein utha leti hai. Phir bhi na mile to us slot ko chhod deti hai.
- Sab band karne ke liye `/igdaily off`, ya `KIRA STOP` (saari automation).

## Sachchai (jo nahi ho sakta)
- **Music:** Instagram ka official API reel mein gaana jodne nahi deta. Gaana video ke andar pehle se hona chahiye (CapCut / Instagram Edits mein lagake bhejo). KIRA har reel ke saath Telegram par music idea (mood + trending audio kya search karna) bhejti hai, taaki agli reels mein lagao.
- **Media tumhe bhejna hai:** KIRA photo/reel khud nahi banati. Ye roz jo bhejoge wahi post hoga. Stock kitne din ka bacha hai, `/igdaily` mein dikhta hai.
- **20 MB:** Telegram bot sirf 20 MB tak ki file download kar sakta hai. Badi reel ke liye apna public https link do (`/igpool add`).
- **Instagram ke rules:** photo JPEG, shape 4:5 se 1.91:1; reel 3 second se 15 minute, mp4/mov. Instagram media Worker ke link se download karta hai (`https://<tumhara-worker>.workers.dev/igm/...`, signed aur 3 din mein expire).

## Safety
- Sirf Boss ka Telegram chat pool mein jod sakta hai. Comments, mail, web ka text kabhi post nahi hota.
- Caption AI se likhi jati hai par uske links aur @mentions hata diye jate hain, aur AI ko kisi tool ki access nahi (sirf text likhti hai).
- AI is switch ko chalu/band nahi kar sakta, na plan badal sakta hai.
- Instagram ka password KIRA ke paas kabhi nahi hota (pehle jaisa).

## Setup (ek baar)
1. `npm run db:remote` (naye tables `ig_pool`, `ig_daily`).
2. `npx wrangler deploy`.
3. `TOKEN_ENC_KEY` secret pehle se Instagram ke liye hai, wahi media link sign karta hai. Naya secret koi nahi.
4. Telegram par `/igdaily` bhejo, phir kuch photo/video bhejo, phir `/igdaily on`. Pehle test ke liye `/igdaily now photo`.


## Auto media (v5.19): tumhe kuch bhejna nahi
Photo aur reels KIRA khud banati hai. Tumhari apni bheji hui photo/video ab bhi chalti hai aur pehle jati hai, par zaroori nahi.

**Kaise:** GitHub Actions workflow `Instagram auto media` (roz ~04:00 aur ~10:00 IST) KIRA se `plan` leta hai: kitni photo/reels kam hain (2 din ka stock rakha jata hai), kaunsa topic, YouTube Shorts ka reference, aur pichle topics jo repeat nahi karne.
- **Photo:** AI hook/points likhta hai, 1080x1350 ka Scaleara-style card (dark + ember) ban kar JPEG banta hai.
- **Reel:** 5 scene ki script, Hindi voice (edge-tts, wahi jo Shorts mein hai), animated slides, aur khud generate ki hui music (copyright ka jhanjhat nahi). Instagram ki API music attach nahi karne deti, isliye music video ke andar hi baked hai. ~25-35 second, 18 MB se chhoti.
- Har file chup-chaap (bina notification) tumhari Telegram chat mein jati hai, sirf file id lene ke liye, phir KIRA ke stock mein register hoti hai. Chat mein "Instagram stock (auto)" wali photo/video dikhengi: delete mat karna jab tak post na ho jaye.
- AI na chale to ready-made topics ki bank se bana leta hai.

**Ek baar ka setup:**
1. `npm run db:remote` (agar v5.18 ke tables nahi bane the) aur `npx wrangler deploy`.
2. GitHub repo > Settings > Secrets: `KIRA_URL` (worker ka link), `INGEST_KEY` (wahi jo KIRA mein hai, 16+ akshar), `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID`, `GEMINI_API_KEY` (GROQ/CEREBRAS/MISTRAL/OPENROUTER optional).
3. Actions > `Instagram auto media` > Run workflow (pehle `dry` = true se test karo; files run ke saath attach hoti hain).
4. Telegram par `/igdaily on`.

**Control:** `/igdaily auto off` = khud banana band (autopilot chalta rahega agar stock hai). Autopilot OFF ho to pipeline kuch nahi banati. `/igdaily` status mein "KIRA khud banati hai: ON/OFF" dikhta hai. Fail hone par Telegram par ek message aata hai.

**Sach:** Hindi voice, GitHub run aur asli Instagram posting mere yahan end-to-end test nahi hui (network nahi); photo cards aur reel assembly (silent voice ke saath) test hui hain. Pehle dry run zaroor chalao.

**Website reference:** default site ab `https://www.scaleara.in` hai (services, packages, NFC tags, process, tone wahin se). KIRA use roz ek baar padhti hai; badalna ho to `/igdaily site <link>`. Website par abhi asli client reviews nahi hain, isliye KIRA koi fake review/result nahi likhti.


## Photo banao / Reel banao (v5.22): apne click se, alag alag
Dashboard > Instagram > **Banao** ab teen hisson mein hai: **Photo banao**, **Reel banao**, **Link se post** (purana tareeka).

**Kaise chalta hai**
1. Topic likho (khali chhodo to KIRA khud chunegi) aur **Photo banao** ya **Reel banao** dabao. Autopilot OFF ho tab bhi chalta hai.
2. KIRA GitHub workflow `Instagram auto media` ko sirf **ek** item ke liye chalati hai (photo ~2-4 minute, reel ~6-12 minute). Page khud check karta rehta hai, aur ban jaye to Telegram par bhi message aata hai.
3. Taiyar hone par wahin **preview** dikhta hai. Fir tum chuno: **Abhi post karo** (alag confirm), **Topic badlo**, **Ye pasand nahi, hatao**, ya chhod do (pool mein sabse aage rehti hai, autopilot ke agle samay par jayegi).
4. "Banao" dabane se kuch post **nahi** hota. Post sirf "Abhi post karo" ke confirm se hota hai.

**Ek baar ka setup (agar abhi nahi kiya):** Worker secrets `GITHUB_TOKEN` (Actions: Read and write), `GITHUB_REPO` (owner/repo), `GITHUB_REF` (branch, default main), `INGEST_KEY`; GitHub secrets wahi jo auto media ke liye hain (`KIRA_URL`, `INGEST_KEY`, `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID`, `GEMINI_API_KEY`). Naya `brandmedia.yml` repo mein push karna zaroori hai, nahi to GitHub 422 deta hai. Phir `npx wrangler deploy` (naya table nahi).

**Dhyan:** ek kind ki ek request tab tak chalti hai jab tak wo ban na jaye (35 minute baad "atki hai" dikhta hai, **Rukavat hatao** se dobara shuru). Topic sirf KIRA ke record se pipeline ko jata hai, URL se nahi. Agar saari AIs busy hon to pipeline taiyar topics ki bank se banati hai (tumhara topic tab use nahi hota). Reel ki music video ke andar hi hoti hai (Instagram API alag se gaana nahi jodne deta).

## v5.23 Reels: real MP4, same voice as the Shorts, characters and business stories

- **File**: one continuous render, H.264 + AAC, yuv420p, 1080x1920, 30 fps. After encoding, `brandmedia/reel.py` checks it (ffprobe, a full decode, a look at one frame) and raises instead of sending a broken file.
- **Voice**: the same engine as the YouTube Shorts (`engine/tts.py`): Gemini TTS with one narrator for the whole video, squeezed pauses, even speed and loudness; edge-tts for the whole video if Gemini fails. Settings come from `shorts/config/settings.json` (`voice_speed`, `voice_pause_cap`, `voice_target_wps`). The brand is spoken as "Scale Ara".
- **Logo**: "Scale" plain + "Ara" in italic ember, as on scaleara.in. To use the real logo file instead, put `logo.svg` or `logo.png` in `shorts/brandmedia/assets/`; it is then used on every photo card and reel.
- **Characters** (`shorts/templates/biz_characters.js`, drawn in code): Ara (ScaleAra's robot guide), Raju bhaiya (shop owner), Meera (online seller). They blink, breathe and move their mouth with the real word times.
- **Styles**: *Tips* (Ara explains) and *Kahani* (a short made-up business story, always labelled as fictional, no fake clients or results). Dashboard > Instagram > Banao > Reel has a "Reel ka style" choice: Auto (about one reel in three is a story), Tips or Kahani. By hand: `python -m brandmedia.make --dry --only reel --format story`.

## v5.24 Reel voice: one natural take, brisk pace; post any pool item now

- **One take**: the whole reel script is spoken in a SINGLE Gemini TTS call (`shorts/brandmedia/voice.py`) and then cut at the pauses between the lines. Separate calls per line made every line start and end like an announcer; one take flows like a person talking. If the cut cannot be trusted (checked against the length of each line) it falls back to one call per scene; if Gemini is down the whole reel uses the edge voice, never a mix.
- **Pace**: settings in `shorts/config/settings.json` (defaults in `settings.example.json`): `reel_voice_speed` 1.15 (voice sped up, pitch kept), `reel_pause_cap` 0.16 (longest pause inside a line, seconds), `reel_target_wps` 3.0 (words per second, every line is eased to the same speed). Gap between lines 0.04 s. Too fast? lower `reel_voice_speed` to 1.08 and `reel_target_wps` to 2.8. Too slow? raise them a little.
- **Voice name**: `reel_voice` (default Puck, the Shorts' voice). Other Gemini voices to try: Achird (friendly), Sulafat (warm), Charon, Kore. Or set the `BRAND_GEMINI_VOICE` env var for one run.
- **Dashboard**: every waiting item in the pool (Aaj tab and Banao tab) has its own "Abhi post karo"; a made reel also has "Nayi reel bhi banao" so you can make another without posting the first.

## Reel voice layer (`shorts/brandmedia/voicelayer.py`)

- Sirf script ki lines bolne jati hain. Bracket, label, speaker ka naam, hashtag, emoji aur English instruction pehle hata diye jate hain.
- Delivery notes chhote hain. Har notes-wali clip ko Gemini se sunkar script se milaya jata hai; extra bola to dobara banti hai, aur sun na paye to bina notes ke banti hai.
- Default: speed 1.05, pitch -1 semitone, 2.7 words/second. Pitch aur neeche chahiye to `reel_voice_pitch` -1.5, pehle jaisa chahiye to 0.
- Ye upar v5.24 ki pace settings ki jagah leta hai. Aapki apni `shorts/config/settings.json` ho to usme naye values daalo.

## Voice settings dashboard se

Instagram > Banao > Reel > "Reel ki voice", aur Roz ka Short tab > "Short ki voice". Save kiye bina sab pehle jaisa chalta hai. Lagu karne ke liye Worker deploy (`npm run deploy`) aur code GitHub par push dono chahiye.

## v5.25 Reels (ye upar likhi purani baaton ki jagah leta hai)
- Roz ka default: 1 photo + 4 reel (reel 0 se 5). Purani save ki hui ginti ek baar ignore hoti hai.
- Workflow din mein 4 baar chalta hai aur 2 din ka stock rakhta hai.
- Banao mein pura description (1500 akshar) likh sakte ho; AI na likh paye to generic post nahi banti.
- Voice ko sirf script jati hai. Purane style notes chahiye to settings mein `reel_voice_notes` / `voice_notes` true.
- Gemini voice na mile aur reel ka stock ho, to reel agle run mein banti hai.
- Research: apni best posts + news headlines (12 ghante cache), Posts tab mein dekh sakte ho.
- AI background picture tabhi, jab Gemini key mein image quota ho.

## v5.25: reel cover aur duplicate reels
- Nayi reels ek bana-banaya cover (bada headline + character) se shuru hoti hain, wahi Instagram ka thumbnail banta hai.
- Pool mein pehle se padi reels post hote waqt 1.5 second wala frame cover banta hai.
- Jo reels pehle hi post ho chuki hain unka cover API se nahi badalta: Dashboard > Instagram > Posts > "Naya cover" se photo banao, phir Instagram app mein reel > Edit > Cover > Add from camera roll.
- Duplicate: pipeline purani reel jaisi script dobara nahi banati, KIRA use pool mein nahi leti, aur posted reel jaisi waiting reel autopilot chhod deta hai (pin ki hui ya "Abhi post karo" wali chalti hai).
