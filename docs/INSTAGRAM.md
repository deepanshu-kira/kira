# KIRA + Instagram (v5.17)

Dashboard ke **Instagram** tab se tum apna Instagram page KIRA se sambhal sakte ho: post / Reel / Story / Carousel schedule, comments padhna aur jawab dena, numbers aur Monday weekly report, aur tumhare **apne rules** se automatic comment-reply.

Sab kuch Meta ke **official API** ("Instagram API with Instagram Login") se hota hai. **Instagram ka password KIRA ko kabhi nahi milta.** Login Instagram ke apne page par hota hai, aur KIRA sirf ek access token rakhti hai (AES-GCM encrypted, `TOKEN_ENC_KEY` se). Password-wale ya cookie-wale bots Instagram ke rules todte hain aur account restrict ho jata hai, isliye wo jaan-boojhkar nahi banaye.

## Zaroori cheezein
1. Instagram account **Professional** ho (Business ya Creator): Instagram app > Settings > Account type and tools > Switch to professional account.
2. Ek free **Meta app** (10 minute, ek hi baar). Facebook Page ki zaroorat **nahi** hai.
3. `TOKEN_ENC_KEY` secret set ho (Google jodte waqt shayad pehle se hai).

## Tarika A: sabse tez (token paste)
1. https://developers.facebook.com > **My Apps > Create app**. Use case mein Instagram wala chuno (type **Business**).
2. App Dashboard > **Instagram > API setup with Instagram login**. Apna Instagram account yahan **Add account** karo (Meta kabhi tester/role maangta hai: App roles mein khud ko add karke Instagram app mein invite accept karo).
3. Account ke saamne **Generate token** dabao, Instagram par login karke token copy karo.
4. KIRA dashboard > **Instagram** > "Token se jodo" box mein paste karo. KIRA pehle Meta se token check karti hai, phir encrypted rakhti hai.

Token 60 din chalta hai. KIRA use apne aap refresh karti hai (token kam se kam 24 ghante purana ho aur expire hone mein 20 din se kam bache hon). Agar kabhi expire ho jaye to tab par "Dobara jodo" dikhega aur Telegram par bhi bata dungi.

## Tarika B: "Instagram se login" button (token copy-paste ke bina)
1. Meta app mein **Instagram > API setup with Instagram login > Business login settings** kholo.
2. **OAuth redirect URI** mein ye daalo (apna `PUBLIC_URL` lagao):
   `https://<tumhara-worker>.workers.dev/oauth/instagram/callback`
3. Wahin dikhne wale **Instagram app ID** aur **Instagram app secret** Worker mein rakho:
   ```
   npx wrangler secret put META_APP_ID
   npx wrangler secret put META_APP_SECRET
   npx wrangler secret put TOKEN_ENC_KEY     # agar pehle se nahi hai
   ```
4. Database mein naye tables jodo (purana data nahi chhota, sab `IF NOT EXISTS` hai): `npm run db:remote`
5. `npx wrangler deploy`, phir Telegram par `/connect_instagram` bhejo ya dashboard > Instagram > "Instagram se login" dabao. Link 10 minute chalta hai. Instagram par Allow karo, KIRA par wapas aao.

Permissions jo maangi jaati hain: `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_comments`, `instagram_business_manage_insights`. Apne hi account ke liye app **Development mode** mein chal jati hai (App Review nahi chahiye).

## Kya kya kaam karta hai
| Kaam | Kaise |
|---|---|
| Followers, 7 din ka reach/views/interactions, latest posts | Instagram tab upar. 45 second cache, "Refresh" se naya. |
| Post / Reel / Story / Carousel | "Nayi post / Reel" card. Photo/video ka **public https link** chahiye (Instagram file khud download karta hai). Reel ke liye `.mp4`/`.mov`. Carousel 2 se 10 links. Khali time = abhi, warna schedule (60 din tak). |
| Caption likhna | "Caption likho" AI se 3 option + hashtags deta hai. Sirf draft, kuch post nahi hota. |
| Comments | Latest posts ke neeche "Comments": Reply, Chhupao/Dikhao, Delete. |
| Auto comment-reply | Sirf tumhare rules: shabd -> jawab (`{name}` = @username, `" | "` se kai jawab, ek random). Har 15 minute, latest 5 posts. Roz ki limit 30. Switch ON karne ke baad ke hi comments par chalta hai. |
| Spam chhupana | Optional switch: link, "DM me", "earn money" jaise comments **hide** hote hain (delete nahi, wapas dikha sakte ho). |
| Weekly report | Har Monday 9:00 IST Telegram par plain numbers. |
| Chat / voice se | "Instagram stats", "comments dikhao", "caption likho ..." chalta hai. Post, reply, hide hamesha **Approve card** banate hain, Autopilot mein kabhi nahi. |

## Safety
- Dashboard se post/reply/delete tumhara **apna click** hai: confirm box mein poora text dikhta hai, aur server `confirm:true` ke bina kuch nahi karta. Phone lock ho ya STOP mode on ho to kuch nahi chalta.
- Comments ajnabiyon ke likhe hote hain: KIRA unhe sirf **data** maanti hai. Comment kisi rule ko match kar sakta hai, par kisi rule, setting ya tool ko badal nahi sakta. Dashboard unhe `textContent` se dikhata hai.
- Publish ek baar shuru hone ke baad kabhi dobara nahi chalta (do baar post na ho). Agar nateeja pata na chale to post "Fail" dikhti hai aur kehti hai Instagram app mein check karo.
- Roz ki post limit KIRA ki taraf se 25 (Instagram 100 deta hai).

## Abhi nahi hai
Instagram DM, seedha phone se photo/video upload (abhi public link chahiye), likes/follows ka automation (Instagram ke rules ke khilaf hai, isliye nahi banayenge).

## Dikkat aaye to
- "Is login se koi Instagram professional account nahi mila": account Professional nahi hai, ya token kisi aur cheez ka hai.
- "Instagram ne ye permission nahi di": Meta App Dashboard mein permissions check karo aur dobara login karo.
- "Instagram ne media accept nahi kiya": link public https ho, seedha file par jaye (login page par nahi), format JPG/PNG ya MP4/MOV ho.
- Numbers "-" dikhein: chhote account (100 se kam followers) ke kuch numbers Instagram deta hi nahi.

## Naye Meta apps (Unified login)
Naye Meta apps mein "API setup with Instagram login" nahi milta, sirf **API setup with Unified login**. KIRA dono type ke token samajhti hai:
1. Meta > Use cases > Instagram API > **API setup with Unified login** > step 1 mein configuration banao (permissions mein `instagram_manage_insights` bhi add karo, ads wali permissions hata sakte ho) aur step 2 mein account ke saamne **Generate token**.
2. Token `EAA...` se shuru hota hai. Account ke naam ke neeche ka lamba number (Instagram account ID) bhi copy karo.
3. Dashboard > Instagram mein token aur **Instagram account ID** dono daalo, "Token se jodo" dabao. KIRA `graph.facebook.com` se baat karegi.
Is type ke token ko KIRA khud refresh nahi karti (system-user token expire nahi hota). "Instagram se login" button sirf purane (Instagram login) apps ke liye hai.

## Dashboard tab (v5.20)
Tab ab 6 hisson mein hai (upar ke numbers hamesha dikhte hain, neeche wala hissa hi load hota hai): **Aaj** (roz ka autopilot), **Banao**, **Queue**, **Posts**, **Auto-reply**, **Account**.
- **Banao**: caption ke neeche live salah (pehli line, hashtag 5-8, CTA, link ka type), Caption copy / Hashtag copy, hashtag sets (tap = caption mein jud jata hai, 30 se zyada kabhi nahi; apne sets sirf is browser mein save hote hain), AI caption ke 3 options alag-alag "Ye use karo" / "Copy", aur samay ke shortcut (shaam 7:30, dopahar 12:30). Ye sab sirf salah hai, kuch bhi block nahi hota. Post ab bhi tumhare confirm dabane par hi jati hai.
- **Posts**: format ka average (Reel vs Photo), "Sabse achhi", engagement %, "Isi jaisa banao" (topic Banao mein bhar deta hai).
- Koi naya server route ya AI call nahi joda. Text sirf textContent se dikhta hai.
