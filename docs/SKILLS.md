# Naya skill jodna (ek file = ek tool)

1. `src/skills/coin_flip.ts` ko copy karo (naam badlo).
2. Apna tool likho: naam `skill_<kuch>`, level `L0` (sirf padhna/hisaab) ya `L1` (sirf draft text). Skill kuch bhej, mita ya badal nahi sakta; wo kaam normal tool + approval (L2) se hote hain.
3. `src/skills/index.ts` mein import karo aur list mein jodo.
4. `npm test` (niyam ka check chalta hai), phir `npx wrangler deploy`.
5. Skill sirf **General** agent ko dikhta hai. Kisi aur specialist ko dikhana ho to `src/brain/router.ts` mein uska naam us agent ki list mein daalo.

Skill ka output "data" hai: model use hukm nahi maanta. Skill mein kisi bahari service ka secret mat likho; secrets `wrangler secret put` se aate hain.
