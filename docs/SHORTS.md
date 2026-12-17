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


## Indian story Shorts (Katha Sagar mode)

Hindu gods, Mahabharat, Ramayan, Vikram-Betaal, Panchatantra, Tenali Rama, Akbar-Birbal, Dashavatar, bhakt, Chanakya and Veer Gatha stories,
told as Hindi mini-films with illustrated scenes, Devanagari karaoke captions and Part 1 / Part 2 series.

**How to use**
- One-off: run the workflow with `theme` = `mahabharat`, `ramayan`, `vikram_betaal`, `krishna_leela`, `shiv_katha`, `devi_shakti`, `hanuman_katha`, `ganesh_katha`, `panchatantra`, `tenali_rama`, `akbar_birbal`, `dashavatar`, `bhakt_katha`, `chanakya` or `veer_gatha` (and optionally `parts` = 1 or 2, `idea` = your own story). Locally: `python main.py --theme vikram_betaal --parts 2`.
- Daily: in `config/settings.json` (copy of settings.example.json) set `"plan_file": "story_plan.json"` (all 7 days are stories) or `"mixed_plan.json"` (stories + one superhero day). Default stays `weekly_plan.json` (superhero, unchanged).
- Ideas: an idea like "Karna ka kavach daan, Mahabharat, part 1 aur part 2" (dashboard, /short idea or --idea) is detected as a story automatically.
- New themes: add an entry to `config/story_themes.json` (pools, art_style, tradition, keywords).

**Part 1 / Part 2**: the story bible (characters with fixed looks, outline per part) is saved in `data/stories.json`, character reference pictures in `data/stories/<id>/`; the workflow commits both. The next day's run makes Part 2 first (same faces, recap line, payoff, moral); Part 1 ends on a cliffhanger with a "Part 2 kal" end card.

**Quality pipeline**: bible -> script (hook, scene-by-scene Hindi narration + the matching picture prompt written together) -> director pass -> story critic (hook, flow, emotion, fidelity, sync; rewrites if < `quality_min`)
-> storyteller voice (silence-trimmed, captions timed to the words) -> character-consistent pictures (reference sheets) -> camera moves, mood effects, crossfades -> Indian drone/raga music -> story safety check.
Settings: `story_target_seconds` (50), `story_max_seconds` (58; YouTube allows longer Shorts now, you may raise it to e.g. 85 for fuller stories), `story_voice` (Gemini voice, default Charon), `story_music_volume`.
Env: `STORY_IMAGES=off` (use painted fallback only), `STORY_SHEETS=0` (skip character sheets, saves image quota), `GEMINI_IMAGE_MODEL`, `GEMINI_STORY_VOICE`.
Fonts: Hind and Tiro Devanagari Hindi (SIL OFL) are bundled in `templates/fonts` so Devanagari renders on GitHub runners.
