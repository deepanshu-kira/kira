# v5.10 Internet ka use (web brain)

## Kya badla
| Cheez | Kya hota hai |
|---|---|
| `web_ask` | Search, top 3 pages padhna, sources ke saath chhota jawab. 6 ghante cache, roz 60 jawab tak (`WEB_DAILY_CAP`). |
| `web_learn` | Jawab ko `[web YYYY-MM-DD] topic: jawab (site)` fact banakar yaad mein rakhta hai. Roz subah 2 sabse purane (30 din+) fact dobara check hote hain; check fail ho to purana fact rehta hai. |
| `holiday_sync` | NSE holiday list: 6 fixed sites + search ke nateeje. 2+ sites ki sahmati = official, save. "tentative/expected" wale pages sirf andaaza: alag se poochti hai. |
| Daily job `webupdate` | 05:00 IST, hidden. Nov se agle saal ki list dhoondhta hai; kuch badle tabhi message aata hai. `/friday webupdate off` se band. |
| `skill_define`, `skill_pincode`, `skill_ifsc` | Keyless public APIs. |

## Bolo
"holiday list update karo", "tentative holiday list laga do", "holiday list force update karo" (apni likhi list bhi badal dega), "2027 mein passport fee kitni hai", "ye yaad rakh lo: ..." ke liye web_learn.

## Search kaise chalti hai
Tavily (agar `TAVILY_API_KEY`) -> Brave (`BRAVE_API_KEY`) -> DuckDuckGo HTML (no key) -> Google News headlines. DuckDuckGo datacenter IP ko kabhi rok sakta hai; tab Tavily ya Brave ka free key lagao: `npx wrangler secret put TAVILY_API_KEY`.

## Safety
- Web text sirf bina-tools wale summary call mein jata hai. Mail/phone/YouTube wale agent ko sirf chhota summary milta hai.
- `web_ask` ke baad us turn mein Autopilot band (web text "untrusted" hai).
- OTP/bank/password jaisa text web query mein nahi jata.
- Holiday parsing plain code hai (AI nahi): page kuch bhi likhe, sirf 2027 ke weekday dates nikalte hain.
