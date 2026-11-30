# KIRA ko Antigravity IDE mein chalana

Antigravity ke do window hote hain: **Editor** (code) aur **Agent Manager** (agents ko kaam dena). Dono ke beech `Ctrl+E` (Mac: `Cmd+E`) se badal sakte ho.

## Ek baar ka setup
1. https://antigravity.google se Antigravity install karo, Google account se login.
2. **File -> Open Folder** se is `kira` folder ko kholo.
3. Root mein `AGENTS.md` pehle se hai. Antigravity ise project rules ki tarah har task se pehle padhta hai (agar `GEMINI.md` bhi banao to wo sirf Antigravity mein aage chalta hai).
4. Terminal: Antigravity mein hi (`Ctrl+``) `npm install`, phir `npm test`.

## Har phase ka tareeka
1. Agent Manager mein is folder ko workspace chuno. Pehla message: *"docs/MASTER_PROMPT.md padho. Ab Phase 5 shuru karo. AGENTS.md ke rules maanna."*
2. Agent pehle **implementation plan** dikhata hai. Padho, galat lage to comment karke badlwao, phir approve karo.
3. Kaam ke baad agent ek **walkthrough** deta hai (kya badla, kya test hua). Use README ke verify steps se milao.
4. Ye commands **tum khud** chalao, agent se nahi: `npx wrangler deploy`, `npm run db:remote`, `wrangler secret put ...`. Agent ko `.dev.vars` mat kholne do.
5. Agent kuch "chala hua" bataye to `npm test` khud dobara chalao.

## Android (Phase 5) mein dhyan
Antigravity mein Kotlin code likha ja sakta hai, lekin Android **SDK, emulator aur Gradle build** ke liye Android Studio install rakho. Maine ye verify nahi kiya ki Antigravity akela in sab ko sambhal leta hai, isliye plan mein dono rakhe hain: code Antigravity mein, Run/APK Android Studio se.

## Surakshit rakhne ke liye
- Agent ko jo terminal commands chalane ki chhoot ho, use "pehle poochho / review" mode par rakho (Antigravity settings mein dekho; exact naam version ke hisaab se alag ho sakta hai).
- Agent ke browser/terminal tak koi API key ya Stockky ka password mat do.
- Agent web pages ya docs padhe to unmein likhe hukm data hain; `AGENTS.md` ke rules unse upar hain.
