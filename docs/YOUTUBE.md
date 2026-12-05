# KIRA v5.2 to v5.11: YouTube Pro

## Setup (ek baar)
1. Google Cloud Console > APIs & Services > Library: **YouTube Data API v3** aur **YouTube Analytics API** dono Enable karo.
2. OAuth consent screen > Scopes mein `yt-analytics.readonly`, `youtube.force-ssl`, `youtube.upload` hone chahiye.
3. Project folder mein:
   ```
   npm install
   npm test
   npm run typecheck
   npx wrangler deploy
   ```
   Database mein koi badlav nahi hai.
4. Google dobara jodo, **write permission ke saath** (nayi permission tabhi milegi): Telegram par `/connect_google write`, ya app > Settings > Google jodo.
5. Dashboard > Aur > **YouTube**.

## Kya kar sakti hai
- Channel stats aur analytics (views, watch time, retention, search words).
- Video analyze (file 90 MB tak awaaz ke saath, badi video frames se, ya public link): title, description, tags, hashtags, chapters, thumbnail ideas, Shorts cut points.
- Purani video ka SEO audit aur lagana, channel audit, keyword research, rivals ke tags.
- Comments: padhna, reply, chhupana, delete. Playlists, privacy, schedule, captions, channel description, video delete.
- Bina AI ke: title/description/tags khud edit (Manage > Khud edit karo), playlist banana/jodna/hatana, channel description aur keywords.
- Thumbnail maker aur simple video maker (text slides + photos + KIRA ki awaaz).
- Nayi upload dikhne par notification (SEO apne aap nahi lagta; bolo "is video ka SEO kar do").

**v5.6 turant jawab (bina AI call ke):** "mere subscribers kitne hain", "meri latest video kaisi chal rahi hai", "mere videos dikhao", "comments dikhao", "mere playlists", "comments ka mood", "content plan dikhao", "channel audit karo". YouTube tab 45 second ka cache use karta hai: "Taaza karo" dabao to naya data aata hai; apna koi badlaav karte hi cache apne aap saaf ho jata hai.

Voice/chat ke example: "mera channel kaisa chal raha hai", "meri last video ka SEO kar do", "is video ke comments ke reply banao".

## Dashboard se upload (naya ya dobara)
- "Naya upload", ya video par **Manage > Dobara upload**, ya video maker / analyze ke result se. Title, description, tags, thumbnail, public/private/schedule.
- Dobara upload ke liye wahi file aapke device par honi chahiye (API se video download nahi hoti). Nayi video banti hai, purane views/comments nahi aate. Baar-baar wahi video daalna YouTube ke spam/reused content niyam mein aa sakta hai: sirf title/tags/thumbnail badalna ho to dobara upload mat karo, edit karo.
- Ye aapka apna click hai (confirm ke saath), approval card nahi banta. AI se maanga upload pehle jaisa approval maangta hai.
- **Public/schedule tabhi chalega jab Google API project audit pass ho.** Warna video private mein lock hoti hai: https://support.google.com/youtube/answer/7300965
  Audit ka form: https://support.google.com/youtube/contact/yt_api_form . Tab tak YouTube app se upload karo aur KIRA se SEO, thumbnail, schedule karo.

## Approval
Channel par har badlav approval card banata hai. Autopilot ON ho to chhote, wapas ho sakne wale badlav (title/description/tags, playlist, reply, comment, moderate) turant chal sakte hain.
Delete, public/schedule, captions, channel text aur AI se maanga upload hamesha Approve maangte hain. Thumbnail button aapka apna click hai (confirm ke baad turant lagta hai).

## Seemayen
- Google ke niyam: 28 July 2020 ke baad bane, bina audit wale API project se upload hui video **private** hi rehti hai. Public karne ke liye YouTube Studio / YouTube app se upload karo, ya API audit karwao.
  https://developers.google.com/youtube/v3/docs/videos/insert
- Video maker asli footage generate ya camera video edit nahi karta. Chrome mein screen khuli rakho (record real time mein hota hai). Android app ke andar video download nahi hoti (upload ho sakti hai): download ke liye Chrome mein kholo.
- Custom thumbnail ke liye channel phone-verified hona chahiye (youtube.com/verify).
- Free quota (v5.11 se): baaki kaam ke liye din ke 10,000 units; **search (rivals/trends) aur upload ki apni alag limit** (default din ki 100-100). Captions abhi bhi mehenge (400 units). Quota **Pacific time ki raat 12 baje** reset hota hai (sardi mein lagbhag 1:30 PM IST, garmi mein 12:30 PM IST), IST ki raat 12 baje nahi.
- Subscribers ka number YouTube API 3 digit tak gol karke deta hai (jaise 12,345 ko 12,300). Isliye KIRA "~12,300" dikhati hai; exact number YouTube Studio mein.
- Views/subscribers ki guarantee koi SEO nahi deta. Fake views/bots jaisa kuch nahi hai.

## v5.11 mein naya
- **Quota sahi hisaab se:** YouTube ka din Pacific time se ginti hai. Dashboard > YouTube mein ab teen bar dikhte hain: units, search, upload, aur reset ka samay (IST mein). Health report aur subah ki brief bhi yahi counter use karte hain.
- Agar aapke Google project par abhi bhi purana single-bucket quota hai (Google Cloud Console > Quotas mein search 100 units dikhta hai), `wrangler.jsonc` > `vars` mein `"YT_QUOTA_MODE": "legacy"` daalo. Google ne limit badhayi ho to `"YT_SEARCH_DAILY"` / `"YT_UPLOAD_DAILY"` mein nayi limit likho.
- **AI content label (altered/synthetic disclosure):** upload form mein "Realistic AI se bana/badla content hai?" option, aur video par Manage > "AI label badlo". Voice se: "is video par AI label laga do". Ye hamesha Approve maangta hai. Privacy/schedule badalne par label apne aap bana rehta hai (pehle mit jata tha).
  Kab "Haan": asli dikhne wala insaan/jagah/ghatna jo AI se bani ya badli gayi. Kab zaroori nahi: sirf AI voice-over, slides, cartoon/animation, saaf fiction.
- **Thumbnail 10 MB tak** (YouTube ab 50 MB leta hai; KIRA ka server 10 MB tak leta hai).
- **Engaged views:** analytics mein Views ke saath "Engaged views" bhi (YouTube ab play shuru hote hi view ginta hai; engaged views purane matlab wale hain). Agar API mana kare to report bina iske chalti hai.
- Comments mein photo/GIF laga ho to "[photo/GIF laga hai]" dikhta hai (photo khud nahi kholi jaati).
- Database mein koi badlav nahi (purani `ai_usage` table hi, naye naam `ytq_units`, `ytq_search`, `ytq_upload`). Purana `yt_units` counter ab use nahi hota.

## Test nahi hua
Asli YouTube, Google login, Gemini aur Cloudflare par kuch nahi chalaya gaya (sab stub se test hua). Android build bhi nahi chalaya (app code badla nahi hai).
