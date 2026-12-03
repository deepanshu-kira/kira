# Skills (ek file = ek ya kuch tools)

KIRA ke paas ab **62 skills** hain (`src/skills/`). Poori list KIRA se poochho: "tum kya kya kar sakti ho?" (skill_capabilities, hamesha asli list banati hai).

| File | Skills |
|---|---|
| calculator, unit_convert | exact maths, units (length/weight/area/bigha/tola/data/temp) |
| timeskills | date maths, countdown, umr, duniya ka samay, time convert |
| finance | GST, EMI, SIP, FD, RD, CAGR, compound, percent, position size, stop/target, profit/loss, avg price, bill split |
| market | Indian market khula/band (holiday list ke saath) |
| web | live mausam, currency, crypto, Wikipedia, anuvaad (sirf fixed public sites, koi key nahi) |
| hindi | number Hindi shabdon mein, Hindi tareekh |
| textkit | base64/url/sha256/reverse/palindrome, UUID, base convert, Roman, stats, prime, timestamp, color, JSON |
| health | BMI, calories, paani, chand ki phase, suryoday/suryast, rashi |
| youtube | tags, hashtags, title/caption/tags ki jaanch, chapters, caption draft, post karne ka samay |
| planning | decision matrix (weighted options), focus plan (Pomodoro blocks) |
| everyday | number in words, dice, random, pick one, password, text stats/case, decide, joke/motivation |

## Naya skill jodna
1. Koi file copy karo (jaise `coin_flip.ts`), naam `skill_<kuch>`, level `L0` (padhna/hisaab) ya `L1` (sirf draft text). Skill kuch bhej, mita ya badal nahi sakta (L2 + approval wale normal tools se hota hai).
2. `src/skills/index.ts` mein import karke `skillTools` mein jodo.
3. General agent ko saare skills dikhte hain. Specialist ko dikhana ho to `SHARED_SKILLS` / `AGENT_SKILLS` (index.ts) mein naam daalo. Scout ko sirf L0 skills mil sakti hain (test check karta hai).
4. `npm test`, phir `npx wrangler deploy`.

Skills phone lock hone par bhi chalti hain (wo koi private data nahi padhtin). Skill ka output "data" hai, model use hukm nahi maanta.
