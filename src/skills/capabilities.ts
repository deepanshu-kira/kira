import type { Tool } from '../tools/registry.ts';

/** Honest, always-current answer to "tumhare paas kya kya hai / kya nahi hai". Built from the real tool list, so it can never go stale. */
export const capabilities: Tool = {
  name: 'skill_capabilities', level: 'L0',
  description: 'ALWAYS use when Boss asks what KIRA can or cannot do / her full list of tools. Returns the real complete list; read it out in full, do not shorten.',
  schema: {},
  run: async () => {
    const { toolSpecs } = await import('../tools/registry.ts');
    const names = toolSpecs().map((t) => t.name);
    const skills = names.filter((n) => n.startsWith('skill_')).map((n) => n.slice(6));
    const n = (...p: string[]) => names.filter((x) => p.some((q) => x.startsWith(q))).length;
    return [
      `KIRA ke paas ${names.length} tools hain (${skills.length} skills + ${names.length - skills.length} main tools).`,
      '1) Yaad aur samay: notes, yaadein dhoondhna/mitana, reminders, abhi ka samay, tareekh ka hisaab, umr, countdown, duniya ka samay.',
      `2) Mail aur Calendar (${n('mail_', 'calendar_')}): unread mail padhna, reply ka draft, aaj/hafte ka calendar, naya event (approval ke baad).`,
      `3) Stock (${n('stock_', 'list_rules', 'add_rule', 'delete_rule')}): hot picks, watchlist, alerts, quote, global cues, rules. Sirf dekhna aur alert, trade KIRA nahi karti.`,
      `4) YouTube aur Studio (${n('youtube_', 'studio_')}): channel ka poora haal, analytics (views, watch time, retention, kahan se log aaye, kaun si search se aaye), har video ki detail, video analyze karna (YouTube link ya dashboard par file chun kar) aur uske hisaab se title/description/tags/chapters/thumbnail ideas, purani video ka SEO audit aur lagana, channel audit, keyword research, rivals ke tags, playlist banana/jodna, comments padhna, reply (ek saath kai), moderate/delete, naya comment, thumbnail (dashboard par), subtitles, schedule, privacy badalna, channel description/keywords badalna, Short/video upload, poora video package (script, voice-over, shot list), content plan. Sab badlaav approval ke baad. Dashboard ke YouTube tab mein simple video bhi banti hai (text slides, aapki photos, KIRA ki awaaz); asli footage generate ya camera video edit nahi kar sakti.`,
      `5) Phone (${n('phone_', 'wa_')}): alarm, timer, torch, app kholna, call/SMS/WhatsApp draft (approval ke baad).`,
      '6) Internet: jo cheez mujhe pata nahi ya badalti rehti hai (dates, rules, rates, holiday list) wo main khud web par dhoondh kar sources ke saath batati hoon (web_ask), zaroori public baatein apni yaad mein date ke saath save karti hoon aur mahine mein dobara check karti hoon (web_learn), NSE ki holiday list khud internet se laakar update karti hoon (holiday_sync, roz subah check). Saath mein news search, link padhkar summary, Wikipedia, live mausam, currency, crypto, anuvaad, English meaning, PIN code, IFSC.',
      '7) Automation: roz ya hafte ke kaam jo KIRA khud chalaye.',
      '8) Paisa-hisaab: calculator, GST, EMI, SIP, FD, RD, CAGR, compound, percent, profit/loss, average price, position size, stop/target, bill split.',
      '9) Health: BMI, calories, paani, chand ki phase, suryoday/suryast, rashi.',
      '10) Hindi: number ko Hindi shabdon mein, tareekh Hindi mein. Utility: unit convert, password, UUID, base64/hash, base convert, Roman, stats, prime, color, JSON, dice, random, coin flip, joke.',
      `11) Personal organizer (${n('task_', 'habit_', 'journal_', 'expense_', 'ledger_', 'person_', 'list_', 'bookmark_', 'goal_', 'metric_', 'reminder_', 'card_', 'day_plan', 'pref_', 'history_')}): tasks/to-do, habits aur streak, diary aur mood, kharcha aur budget, udhaar ka hisaab (sirf copy mein, paisa nahi bhejti), logon ke janamdin, shopping/packing lists, links read-later, goals, paani/weight/neend jaisa tracking, repeat reminders aur snooze, flashcards, aaj ka plan, purani baat-cheet mein dhoondhna, decision matrix aur focus plan.`,
      `Sab skills: ${skills.join(', ')}.`,
      'NAHI kar sakti: banking, UPI/payment, OTP ya password padhna, Stockky par asli trade, live camera, smart-home control. Mail/SMS/comment bhejna hamesha Boss ki approval se hota hai.',
    ].join('\n');
  },
};
