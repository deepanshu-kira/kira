# "Hey Kira" wake word (optional, needs you)

Maine isko pura chalu nahi kiya: custom wake word ek trained keyword file maangta hai jo aapke Picovoice account se banti hai. Neeche ka raasta Picovoice ke Android quick start ke hisaab se hai; maine ise phone par chalaya nahi.

1. console.picovoice.ai par account banao, **AccessKey** copy karo (ye secret hai, git mein mat daalna).
2. Console mein custom wake word "Hey Kira" train karo, platform **Android** chuno, `.ppn` file download karo. Personal, non-commercial use ke liye hai; free plan ki shartein Picovoice badal sakta hai, unki site dekho.
3. File ka naam `hey_kira.ppn` karke `android/app/src/main/assets/` mein rakho (git ignore ho chuki hai).
4. App dobara build karo. Is file ke hone par Gradle apne-aap Porcupine ka code aur library jodta hai. Library ka version (`3.0.2`) mere yaad se likha hai: Maven Central par `ai.picovoice:porcupine-android` ka naya version dekhkar `app/build.gradle.kts` mein badal lo. Keyword file ko `setKeywordPath("hey_kira.ppn")` se asset naam se load karna bhi docs se pakka nahi kiya.
5. App -> Settings -> **Wake word: Picovoice AccessKey daalo**, phir **Wake word chalu karo** (mic ki permission do).
6. Bolo "Hey Kira". Android 10+ background se screen nahi khol sakta, isliye notification aati hai "Haan Boss? Tap karke bolo"; use tap karo aur bolo. (Bina haath lagaye pura conversation abhi nahi hoga.)

Dhyan: "Kira" Hindi/English dono accents mein kitna pakdega, ye test karna padega (sensitivity `0.7`, `PorcupineDetector.kt` mein badal sakte ho). Mic hamesha khula rehne se battery kharch hoti hai; notification ke "Pause/Sleep" buttons se rok sakte ho.
