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

## Roz 2 Shorts + auto approve
- Instagram: har scheduled post se 30 min pehle Telegram notify (Approve / Cancel); jawab na do to post ho jaati hai.
- Public hone ka samay: 1 PM aur 7 PM IST (KIRA setting `shorts_slots`). 30 min pehle Telegram par approval; jawab na mile to auto public. `shorts_auto` = off se band.
- Zaroori: Worker mein `GITHUB_TOKEN`, `GITHUB_REPO`. Safety check fail wali video kabhi auto public nahi hoti.
- Uchcharan theek karna ho: `shorts/config/pronunciation.json`.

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
Settings: `story_target_seconds` (55: the script is written to this length), `story_max_seconds` (58; never above 59, a longer video is shortened or not made), `queue_ahead` (2: how many finished Shorts wait in the queue, 1 to 7), `story_voice` (Gemini voice, default Charon), `story_music_volume`.
Env: `STORY_IMAGES=off` (use painted fallback only), `STORY_SHEETS=0` (skip character sheets, saves image quota), `GEMINI_IMAGE_MODEL`, `GEMINI_STORY_VOICE`.
Fonts: Hind and Tiro Devanagari Hindi (SIL OFL) are bundled in `templates/fonts` so Devanagari renders on GitHub runners.

## v5.18: script writing in separate layers (voiceover, delivery, screen, character, scene)

Ab har scene ke 4 hisse alag-alag likhe jaate hain, taaki **voiceover mein sirf bolne wale shabd** rahein aur koi direction, on-screen text ya picture note usme na ghus jaye:

| Layer | Field (scene mein) | Kaam |
|---|---|---|
| voiceover | `narration` | Sirf Devanagari Hindi jo awaaz bolti hai (aur captions mein dikhta hai). Brackets, labels, digits, emoji, links hata diye jaate hain. |
| delivery | `delivery` | **Kaise** bolna hai: `tone`, `pace`, `pause_after`, `emphasis` (sirf wahi shabd jo voiceover mein hain). Voice ke "director's notes" mein jaata hai, kabhi bola nahi jaata. |
| screen | `visual`, `beats` | 1-4 shabd ka keyword card. Voiceover ki copy nahi. |
| character + scene | `cast`, `action`, `scene_brief`, `art`, `image_query` | Kaun screen par hai, kya kar raha hai, aur background ki setting, time, light, mood, focus. |

- **Character building (normal Shorts):** `cast.PROFILES` mein Vee, Spark, Shade, Pixel ka poora profile (role, personality, kaise bolte hain, kis scene ke liye, best emotions). Writer ko ye prompt mein milta hai, aur har scene ke liye ek `action` (3 se 9 shabd, jaise "points a magnifier at a glowing battery cell"). Voice ka `tone` aur character ki `emotion` ek saath chalte hain.
- **Scene building:** `picture.scene` = {setting, time, light, mood, focus}; code ise `art` (background picture prompt) mein jodta hai.
- **Story Shorts:** bible mein ab har character ka `role`, `personality`, `speech`, `expressions`, `relations` aur structured `appearance` (face, build, hair, attire, ornaments, signature, colors; code inhe ek fixed `look` mein jodta hai) hota hai, aur 2-4 `locations` (jagah har baar ek jaisi dikhti hai, Part 2 mein bhi). Har scene ka `shot` (shot_type, location, time_of_day, light, action, expressions, props) alag likha jaata hai aur code isse `image_prompt` banata hai; story voice ke liye `delivery` alag.
- **Alag files:** har run ke `script_pack/` folder mein (prepare mode mein `output/ready/script_pack/`): `voiceover.txt` (sirf bolne wale shabd, ek scene ek paragraph), `voiceover.json` (line + delivery + seconds), `onscreen.json`, `shotlist.json` / `shotlist.md`, `characters.json` (story bible).
- **Script checks bina model ke** (`engine/script_lint.py`): lamba hook, greeting se shuru, digits, voiceover mein direction/label, card mein poora sentence, CTA nahi, ek jaisi shuruaat, ek hi character, flat delivery. Editor pass aur quality gate dono isse use karte hain; editor agar in checks ko bigaade to purana draft rakha jaata hai.
- **Prompts:** hook/retention/spoken-Hindi rules, ek format sample (kisi channel ka topic nahi), `format_hint` ab writer tak pahunchta hai, aur brief mein `payoff` (jo sawal shuru mein khule aur ant mein khule) aur `visual_motif`.
- **Quality critic:** normal Shorts ke liye hook, clarity, accuracy, value, retention, voice, visuals; story ke liye hook, story_flow, emotion, fidelity, sync, characters, voiceover.
- **Beats:** cue word thoda galat ho to sabse paas ka bola hua shabd chuna jaata hai; do beats ke beech kam se kam 0.9 second.
- Purane (flat) JSON aur purani saved story bibles (Part 2 ke liye) ab bhi chalte hain. Naye tests: `shorts/tests/test_layers.py`.

## v5.19: natural voice pace + saved characters

**1. Natural pace (`shorts/engine/pace.py`).** Gemini ki awaaz har comma/full stop par 0.5 se 1.2 second chup rehti thi aur dheere bolti thi, isliye Short sust aur robotic lagta tha. Ab awaaz banne ke BAAD (Gemini aur edge-tts dono ke liye) har clip ko ye milta hai:
- har lamba pause chhoti saans mein badal jaata hai (line ke andar kabhi `voice_pause_cap` = 0.30 s se lamba nahi; chhoti saans jaisi hai waisi rehti hai),
- clip ke start/end ki chup trim hoti hai (end mein kitni chup rehti hai wo line ke `pause_after` se: none 0.04 s, short 0.12 s, long 0.28 s),
- Gemini awaaz thodi tez ki jaati hai, pitch wahi rehti hai: `voice_speed` (normal Short, default 1.10) aur `story_voice_speed` (story, default 1.06); `1.0` = band. edge-tts ki apni `voice_rate` hai (story ka default ab `+4%`, pehle `-4%` tha),
- caption aur on-screen beat ka timing **asli bole hue hisson** par bithaya jaata hai (chup ko ffmpeg se naapa jaata hai, punctuation par shabd baantne ki jagah), isliye captions awaaz se chipke rehte hain.
Director's notes bhi badle: "never rushed" ki jagah "brisk, flowing, tiny breaths"; `slow` pace ab sirf `sad` tone ke liye hai. Scene ke beech ka extra pad 0.35 s se 0.15 s hua. Agar pace step fail ho to bani hui awaaz jaisi thi waisi rehti hai (Short kabhi nahi rukta). `data/voice_rate.json` (story ke liye seekhi hui words/second) ab 2.45 se shuru hoti hai aur har run ke saath seekhti rehti hai.

**2. Character layer (`shorts/engine/characters.py`).** Poore channel ke liye ek library: `data/characters.json` (workflow ise commit karta hai) aur story characters ki reference pictures `data/characters/<id>.jpg`.
- **Normal Short:** script se pehle ek chhota *casting call*: model topic aur saved cast dekhta hai (Vee, Spark, Shade, Pixel + library ke created characters) aur 2 se 4 characters chunta hai, har ek ka `job` is Short ke liye. Agar topic ko aisa role chahiye jo koi nibha nahi sakta (rival, sidekick, expert, witness) to wo ek **naya original character** banata hai: naam, role, personality, bolne ka tareeka, awaaz (`voice`, `voice_tone`), expressions, relations, catchphrase, fixed appearance, aur drawing style (rang, baal, emblem). Naya character turant save hota hai; ek Short mein zyada se zyada 2 (`max_new_characters`). Franchise ke naam (Batman, Spider-Man...) kabhi nahi bante.
- **Writer ko kya milta hai:** "THIS SHORT'S CAST PLAN" + chune hue characters ka poora description, taaki script har character ki apni awaaz mein likhi jaye. Quality rewrite bhi wahi cast rakhta hai.
- **Screen par:** saved character apne rang, baal, emblem aur chashme ke saath draw hota hai, neeche naam ka tag dikhta hai. Awaaz ke director's notes mein uski `voice` ka note jaata hai.
- **Story Shorts:** bible ke har naam wale character (Krishna, Hanuman...) library mein save hote hain. Agla story jisme wahi person aaye, use saved id, look, personality aur speech wapas milte hain (library jeetti hai), aur reference picture dobara nahi banti. "king", "farmer" jaise generic roles share nahi hote.
- **Yaad rakhna:** har Short ke baad appearances aur topics gin jaate hain; library bhar jaye (24 created, 80 story) to sabse kam istemal hone wale pehle hatte hain. `script_pack/characters.json` mein is Short ke characters ki poori profile bhi jaati hai. Dekhne ke liye: `python -m engine.characters` (shorts/ folder mein).
- Naye tests: `shorts/tests/test_pace.py`, `shorts/tests/test_characters.py`.
