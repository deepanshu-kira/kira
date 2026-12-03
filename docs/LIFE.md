# KIRA personal organizer (Phase 13)

Sab kuch plain code hai: na AI call, na extra cron. Telegram `/life` se poori list milti hai. Chat mein bhi bol sakte ho ("kal report bhejni hai task add karo", "aaj 250 chai pe kharch hua").

| Cheez | Telegram | Chat tools |
|---|---|---|
| Tasks (due, priority, tag) | /task /tasks /done /task_del | task_add, task_list, task_done, task_delete |
| Habits + streak | /habit /habits | habit_add, habit_log, habit_status, habit_delete |
| Diary + mood | /journal /mood /diary | journal_add, journal_read, journal_delete |
| Kharcha + budget | /spend /spent /budget | expense_add, expense_report, expense_delete |
| Udhaar (sirf copy, payment nahi) | /udhaar | ledger_add, ledger_list, ledger_settle |
| Logon ke birthday, note | /person /people | person_save, person_find, person_delete |
| Lists (shopping...) | /list | list_add, list_show, list_item_done, list_clear |
| Links | /link /links | bookmark_add, bookmark_list, bookmark_done |
| Goals, metrics | /goal /goals /log /metric | goal_*, metric_* |
| Repeat reminder | /repeat /repeats /snooze | reminder_repeat_*, reminder_snooze, reminder_delete |
| Flashcards (SM-2) | /card /review /grade | card_add, card_next, card_grade |
| Aaj ka plan | /plan | day_plan |
| Settings | /pref home_city Lucknow | pref_set, pref_get |
| Purani baat-cheet | /recall | history_search |

Morning/night/weekly briefs mein apne aap personal section judta hai (sirf tab jab data ho).
Delete wale AI tools approval maangte hain; Telegram par aap khud likhte ho to seedha.
Phone lock ho to sirf quick capture chalta hai (task, habit, kharcha, metric, diary).
Privacy: jo tool data wapas deta hai (kharcha, diary) wo AI ko tabhi jaata hai jab aap AI se poochho. Backup ab personal data bhi rakhta hai, use safe jagah rakho.

## Phase 14 (v2.5)
- **Dashboard se likhna**: Life tab mein task jodo, kharcha jodo, task "Ho gaya", habit "Aaj ho gaya". Delete wahan nahi hai (wo Telegram ya chat approval se). Phone lock ho to sirf task/habit/kharcha jud sakta hai, task poora karna nahi.
- **Naye repeat types**: `weekdays 09:00` (Somvar-Shukravar), `weekends 10:00`, `monthly last 18:00` (mahine ka aakhri din, leap year sahi).
- **Kharcha chart**: category ke hisaab se aur pichhle 14 din (dashboard mein, textContent aur div se).
- **Weekly report**: sabse pakki habit, sabse zyada chhooti habit aur lambi streak.

## Phase 15 (v2.6)
Sab plain code hai (bill photo ko chhodkar, jisme ek Gemini call lagti hai).

| Cheez | Telegram | Chat/Live tools | Dashboard Life tab |
|---|---|---|---|
| "N din pehle" reminder | `/before 2 2026-12-20 09:00 Bijli bill`, `/before 2,0 monthly 15 09:00 EMI`, `/before 1 yearly 25/12 10:00 Shaadi`, `/befores`, `/before_del 2` | reminder_before_add / _list / _delete | "Din pehle yaad dilao" |
| Birthday ek din pehle (shaam 6 baje ke baad) | `/pref bday_ping off` se band | apne aap | - |
| Notes + ideas (tag, search) | `/note ... #tag`, `/idea ...`, `/notes [#tag\|idea\|shabd]`, `/note_del 3` | notebox_add / _find / _delete | "Notes aur Ideas" |
| Pomodoro | `/pomo 25 x3 naam`, `/pomo`, `/pomo stop` | pomodoro_start / _status / _stop | "Pomodoro" |
| Bolke likhna | `/say kharcha 200 chai` | Live: expense_add, task_add, habit_log, notebox_add | mic wala "Bolke likho" box |
| Smart salah | `/suggest` (weekly brief mein bhi) | smart_suggest | "Smart salah" |
| Bill ki photo | - | - | "Bill ki photo se kharcha" |

- **Bolke likhna** ke patterns: `kharcha 200 chai`, `kharcha chai 200`, `kharcha 2k rent`, `task report bhejna kal`, `habit water ho gaya`, `note ... #tag`, `idea ...`, `diary ...`, `mood 4 thaka hua`, `pomodoro 25 x3 padhai`, `pomodoro stop`. "200 kapde" 200 hi rehta hai (k tabhi hazaar jab 2k jaisa chipka ho). Samajh na aaye to mana karke help dikhata hai, andaaza nahi lagata.
- **Din pehle**: kai offsets ek saath (`2,0` = 2 din pehle + usi din). Reminder save karte waqt jo ping ka samay nikal chuka ho wo "bhej diya" maan liya jata hai, to turant late nahi bajta. Monthly 31 tareekh chhote mahine ke aakhri din par aati hai.
- **Pomodoro**: 10-90 min, 1-8 round, 4th round ke baad 15 min break. Ping Telegram par, cron 5 minute ka hai to ping 0-5 min late ho sakti hai. Poora focus `focus` metric mein jud jata hai.
- **Smart salah**: sirf aapke apne aankde (is hafte vs pichhle 4 hafte, mahine ki raftaar vs budget, girti habit, overdue tasks, mood). Kam se kam 2 hafte ka kharcha chahiye warna kuch nahi kehta.
- **Bill photo**: dashboard photo ko browser mein crop aur chhoti karta hai, phir ek baar Gemini ko jaati hai (store nahi hoti, din mein 20 tak). Aapko card/bank number na dikhne ka tick lagana padta hai. Jawab sirf DRAFT hai (rakam, category, dukaan, tareekh, aur bill ke alag-alag items); "Save kharcha (ek total)" ek entry banata hai. Agar kai items padhe gaye to har item ki apni row dikhti hai (naam, rakam, category badal sakte ho, ya "Hatao" se nikal sakte ho), neeche items ka jod bill ke total se milaya jaata hai (tax/discount se farq ho sakta hai, bas dikhata hai), aur "Alag-alag save" har item ko apni category ke saath alag kharcha bana deta hai (ek bill mein 20 item tak; ek bhi galat ho to kuch save nahi hota). Phone lock ho to padhna band hai.
- Dashboard par task, note, din-pehle reminder, naye kharche, diary, udhaar entries aur logon ke saath "Hatao" button hai (confirm poochta hai, phone lock par band). Telegram/voice se har delete ab bhi approval maangta hai.
- **Notes pin/edit (v2.8)**: dashboard mein har note par Pin/Unpin, Badlo (text aur #tag badalte hain), Hatao. Pinned note hamesha upar (10 tak). Telegram: `/note_pin 3`, `/note_unpin 3`, `/note_edit 3 naya text #tag`. Voice/chat tools: `notebox_pin`, `notebox_edit`. Pin ke liye nayi table `note_pins` (schema dobara chalana safe hai).
- **Din-pehle edit (v2.8)**: dashboard mein "Badlo" form bhar deta hai, "Badlav save" dabao. Telegram: `/before_edit 3 text Naya naam` ya `/before_edit 3 when 2,0 2026-12-20 09:00`. Naya samay lagne par purani "bhej diya" ginti saaf hoti hai, aur jo ping ka samay nikal chuka wo late nahi bajta. Tool: `reminder_before_edit`.
- **Live voice se bill (v2.8)**: Android mein bill ki photo Share karo -> KIRA -> "Ye bill hai" -> "Haan, nahi dikh raha". Server photo padhkar sirf DRAFT 15 minute rakhta hai (photo kabhi nahi, sirf rakam/naam). Phir Live voice mein bolo "bill bheja": KIRA `bill_draft_read` se batati hai, aur aapke "haan, alag-alag/ek total" kehne par hi `bill_draft_save` chalta hai. Ek draft sirf ek baar save hota hai. Phone lock par ye tools band hain.
- **Kharcha CSV**: Telegram `/export_spend [month|all|2026-11]` file bhejta hai; dashboard mein chart ke upar "Is mahine ki CSV" / "Poori CSV". Excel/Sheets mein khulti hai (hindi theek dikhe isliye BOM), akhir mein TOTAL row. `=`, `+`, `-`, `@` se shuru hone wale note ke aage `'` lag jaata hai taaki formula na chale. Phone lock par band.
- **Habit reminder**: `/habit_remind water 08:00` roz us samay poochta hai, par agar us din habit ho chuki ho to chup rehta hai. `/habit_remind water off` band, `/habit_reminds` list. Agar system 3 ghante se zyada band tha to purani ping nahi bhejta. Save karte waqt jo samay nikal chuka ho wo kal se shuru hota hai.
- **Mahine-dar tulna**: `/trend` ya dashboard mein "Pichhle 6 mahine" chart. Saath mein ek line: isi tareekh tak pichhle mahine kitna gaya tha aur is mahine kitna (jaise "70% kam"), taaki adhoora mahina poore mahine se na tulna ho.
- Phone lock par chalte hain: kharcha, task, habit, metric, diary, note/idea. Timer aur deletes unlock/approval maangte hain.
- Live voice bhaari lage to `wrangler.jsonc` ke `vars` mein `"LIVE_TOOLSET": "core"` daalo (sirf rozmarra ke ~50 tools declare honge).

