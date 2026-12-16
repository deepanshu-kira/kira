# Job finder + application tracker (v5.16)

Aapka job finder `jobs/` mein hai. GitHub par roz 2 baar (7:30 subah, 7 shaam IST) naukri/jobs dhoondhta hai, aur match hue jobs KIRA ko bhej deta hai.

## Kya milta hai
- **Dashboard > Jobs**: tracker (Naya / Queue / Applied / Jawab / Interview / Offer / Reject), filter, search, har job ka status badalna.
- **Ek click apply**: "Sab acche jobs apply queue karo" sabse acche naye jobs (match % ke hisaab se, 25 tak) queue karta hai. Phir "Agle 5 links kholo" se apply links naye tabs mein khulte hain, aur sab ho jaye to "Sab applied mark karo".
- **Notification** (Telegram + app push):
  - naye acche jobs (default 60%+; `/jobs alert 70` se badlo),
  - applied job par 7 din tak jawab na aaye to follow-up yaad,
  - **company ka mail aaye** (interview / test / offer / reject / koi jawab) to KIRA Gmail se pakad ke status khud badalti hai. Iske liye Google jodna zaroori hai.
- Telegram: `/jobs`, `/jobs new`, `/jobs apply all`, `/jobs done all`, `/jobs track`, `/job <id> interview`.

## Seedha sach: "sab jagah apne-aap apply" kyun nahi
LinkedIn/Naukri/Indeed par login, OTP, captcha aur "bot" ka pata chalne par account ban ho jata hai. KIRA aapke naam se wahan login karke form nahi bharti. Isliye apply ka aakhri click aapka rehta hai; baaki sab (dhoondna, chhantna, links ek saath kholna, tracking, yaad dilana, mail se status) automatic hai.

## Secrets (GitHub repo > Settings > Secrets > Actions)
| Secret | Zaroori? | Kya hai |
|---|---|---|
| `JOB_SEARCH_PROFILE` | **optional** | Sirf backup. Resume dashboard se upload karoge to iski zaroorat nahi (neeche dekho) |
| `KIRA_URL` | haan | KIRA Worker ka address |
| `INGEST_KEY` | haan | wahi 16+ akshar ki string jo Worker mein hai (docs/SHORTS.md) |

Worker mein: `INGEST_KEY` secret, `npm run db:remote`, `npx wrangler deploy`.

## Resume se profile (v5.16.1)
Dashboard > Jobs > "Resume aur profile": PDF, DOCX ya TXT upload karo (4 MB tak), ya text paste karo.
- KIRA resume padh ke naam, roles, skills, experience, shehar, links nikaalti hai. AI na chale to bhi text se jo ho sake nikaalti hai.
- Jo nahi mila, "KIRA ko nahi mila" mein sawal ki tarah dikhta hai (roles, shehar, skills, experience zaroori; salary, notice period, work mode baad mein kaam aate hain). App mein bharo, bas.
- Aapka bhara hua jawab nayi resume dalne par bhi nahi badalta.
- Job finder ab yahi profile use karta hai (`fetch_profile.py`). Profile adhoora ho to workflow `JOB_SEARCH_PROFILE` try karta hai.
- Telegram: `/jobs profile`, `/jobs profile set expected_ctc 18 LPA`. Resume file sirf dashboard se jati hai.
- Resume text KIRA ke database mein rehta hai; "Resume hatao" se mita sakte ho.

## Pehli baar
GitHub > Actions > "Job finder" > Run workflow. Kuch minute baad Jobs tab mein jobs aa jate hain.
