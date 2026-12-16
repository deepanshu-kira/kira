# Roz ka YouTube Short (v5.16)

Aapka YouTube automation ab KIRA ke andar `shorts/` folder mein hai. Har din ek Short banta hai, **din ke hisaab se alag theme**:

| Din | Theme |
|---|---|
| Mon | Marvel Theory Monday |
| Tue | Secret Details Tuesday |
| Wed | DC Lore Wednesday |
| Thu | Trending Thursday |
| Fri | Power Scaling Friday |
| Sat | Secret Objects Saturday |
| Sun | Origin Story Sunday |

Channel: **HeroVerse** (`shorts/config/settings.example.json` + `niches.json` ka `heroverse`). Auto topic chunne se pehle Gemini Google Search se dekhta hai ki abhi superhero duniya mein kya trend kar raha hai (fail ho to pools se topic banta hai).

Theme, topics ke pools aur scene ka mix badalna ho to `shorts/config/weekly_plan.json` edit karo (agar theme ka naam badalte ho to `src/shorts/plan.ts` mein bhi wahi naam; `npm test` pakad leta hai agar dono alag hon).

## Kaise chalta hai
- `.github/workflows/shorts.yml` roz **7 baje shaam (IST)** chalta hai, aur 9 baje aur 11 baje retry (GitHub kabhi cron late ya skip karta hai). Din mein ek hi Short jata hai: bana ho to baaki runs chup-chaap nikal jate hain.
- Video GitHub par banta hai (Gemini script, edge-tts awaaz, Chromium + ffmpeg render). Cloudflare Worker par ye chal nahi sakta.
- Bante hi KIRA ko khabar jati hai: dashboard ka **Shorts** tab aur Telegram `/short`.
- Raat 11:30 tak Short na bana to KIRA Telegram par bata degi (`/short watch off` se band).
- Telegram: `/short`, `/short plan`, `/short test`, `/short day thu`.

## Idea se Short (v5.16.1)
Short ka topic teen jagah se aa sakta hai, is order mein: **manual idea** > **queue ka agla idea** > hafte ka theme (auto).
- Dashboard > Roz ka Short > "Apna idea do": idea likho, "Abhi banao" ya "Queue mein daalo".
- Telegram: `/short idea <text>` (queue), `/short ideas`, `/short drop <id>`, `/short make <id>`, `/short now <idea>`. Aaj ka Short ban chuka ho to dobara banane ke liye aage `force` likho.
- Queue ka idea tabhi "used" hota hai jab uska Short sach mein record ho (fail hua to idea queue mein hi rehta hai).
- Har Short: idea -> brief (angle, key points, hooks) -> script -> editor pass -> 58 second ki jaanch (zyada ho to beech ke points kaat deta hai) -> safety check -> upload. Code wale Short mein syntax colours aate hain. Title/description mein `#Shorts` apne-aap.
- GitHub workflow mein ab `idea` aur `idea_id` inputs hain. Naya secret koi nahi.

## Secrets: GitHub repo > Settings > Secrets and variables > Actions
| Secret | Zaroori? | Kya hai |
|---|---|---|
| `GEMINI_API_KEY` | haan | script ke liye (aapke paas pehle se hai) |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN` | haan | pehle wale automation wale hi. Naya banana ho: `python shorts/scripts/youtube_oauth_setup.py client_secret.json` (apne computer par, ek baar) |
| `KIRA_URL` | **naya** | KIRA Worker ka address, jaise `https://kira.xxx.workers.dev` (bina end `/` ke) |
| `INGEST_KEY` | **naya** | koi bhi random 16+ akshar ki string. Wahi value Worker mein bhi |
| `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID` | optional | Short ban jane par seedha message. KIRA wale hi bot ka token/chat id use kar sakte ho |

## Worker mein (Cloudflare)
1. `npx wrangler secret put INGEST_KEY` (GitHub wali value).
2. `npm run db:remote` (naye tables `shorts` aur `jobs` bante hain).
3. `npx wrangler deploy`.
4. (Optional, "abhi banao" button ke liye) `npx wrangler secret put GITHUB_TOKEN` aur `GITHUB_REPO` (`owner/repo`). Token: GitHub > Settings > Developer settings > Fine-grained token, sirf is repo par, permission **Actions: Read and write**.

## Pehli baar test
GitHub > Actions > "Daily YouTube Short" > Run workflow > `dry_run = true`. Poora video banta hai, upload nahi hota.


## Extra Shorts on a trending topic (kabhi bhi)

Roz ke Short ke alawa, jab bhi chaho ek EXTRA Short live trending topic par bana sakte ho:

- Telegram / dashboard command box: `/short trend` (dry run: `/short trend test`)
- Dashboard > Shorts: **Trending Short (extra)** button
- GitHub > Actions > Daily YouTube Short > Run workflow > `trending = true`
- Command line: `python main.py --trending`

Kaise kaam karta hai: Gemini Google Search se abhi ke superhero trends nikalta hai (har baar `weekly_plan.json` ke `trending.focus_areas` mein se ek alag angle: Marvel, DC, shows, theories, box office, leaks...). Topic usi list mein se chuna jaata hai; agar trends nahi mile to Short nahi banta (evergreen topic par nahi girta) aur Telegram par bata deta hai. Extra Short roz ke Short mein nahi ginta, queue ka idea use nahi karta, aur roz ke 7 baje wale Short ko rokta nahi. Theme, angles aur scene mix badalne ke liye `shorts/config/weekly_plan.json` ka `"trending"` entry edit karo.

## v5.17: Hindi Shorts with character, graphics and music
- Narration and voice are Hindi (`voice.hi` in shorts/config/settings.json, default hi-IN-MadhurNeural). Titles, descriptions and on-screen text are Hinglish in Latin script.
- No subtitles: each scene has 1-3 "beats" (short styled words with an icon) that pop up exactly when the matching spoken word is said.
- "Vee", an original robot host, animates (lip movement, wave, blink); backgrounds are animated per scene.
- Music is generated by shorts/engine/music.py (no downloads, no copyright claims) and ducks under the voice. Put your own royalty-free files in shorts/assets/music/ to use those instead; `music_volume` sets the level.
- Font: Anton (SIL Open Font License) is bundled in shorts/templates/fonts/.
