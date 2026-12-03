# KIRA Android app (Phase 5 to 9)

**Maine ye app build nahi kiya.** Source Kotlin mein hai, koi library nahi sirf Firebase push ke liye. Pehli baar build mein chhoti galtiyan nikal sakti hain: error mujhe bhejo.

## Build karne ke 2 tareeke
**A. Android Studio (seedha):** `android/` folder kholo, Gradle sync, phone USB debugging ON karke Run. Agar Studio naye AGP/Kotlin version suggest kare to accept karo.
**B. GitHub Actions (laptop par kuch nahi):** repo push karo -> Actions tab -> "Build KIRA APK" -> Run -> artifact `kira-debug-apk` download -> phone par install (unknown sources allow).

## Push notification (optional)
1. console.firebase.google.com par project banao, Android app add karo, package `com.kira.app`.
2. `google-services.json` download karke `android/app/` mein rakho (git mein nahi jaata). Actions ke liye: file ko base64 karke GitHub secret `GOOGLE_SERVICES_JSON_B64` mein daalo.
3. Project settings -> Service accounts -> Generate new private key -> poora JSON `npx wrangler secret put FCM_SERVICE_ACCOUNT` mein paste.
Push na ho to bhi app chalta hai: khulte hi approvals aur phone commands khud fetch karta hai.

## Pehli baar
1. App kholo, mic aur notification permission do.
2. Telegram `/pair` -> code. App ki pair screen mein server URL (default tumhara workers.dev) aur code.
3. "Mic" dabao aur bolo. Lamba dabao = bhasha hi-IN / en-IN badle.
4. WhatsApp: app mein Settings > "WhatsApp: jaanch aur setup" kholo, wahan se Notification access ON karo; Telegram `/wa allow <naam>`. Android 13+ par switch grey ho to App info > teen dot > "Allow restricted settings". Battery wale button se KIRA ko "Unrestricted" karo.
4b. YouTube: **YouTube** chip se video upload (pehle Telegram `/connect_google write`). Camera chip: Android 10+ par.
5. Widget: home screen par widget jodo. Tile: quick settings edit mein KIRA tile.

## Android ki seemaayen
- Background mein app screen nahi khol sakta (Android 10+): alarm/timer/dial wagairah ke liye notification aati hai, tap karo. Torch background mein bhi chalti hai.
- Meeting mode Android speech recognition par: shabd chhoot sakte hain.
