"""Plain content bank (no AI): used when every AI is busy, so the page still gets fresh, correct posts.
Each pillar has 2 photo cards and 1 reel. Nothing here invents clients, numbers or results."""

from __future__ import annotations

PHOTOS = {
    "website": [
        {"layout": "list", "headline": "Website ke 3 must-have", "points": ["Mobile par 3 second mein khule", "Pehli screen par offer saaf dikhe", "WhatsApp aur Call button har jagah"],
         "note": "Website ke 3 must-have: mobile par tez, pehli screen par saaf offer, WhatsApp aur Call button."},
        {"layout": "versus", "headline": "Website: galat vs sahi", "wrong": ["Bhaari photos, slow site", "Offer kahin chhupa hua"], "right": ["Chhoti photos, tez site", "Pehli line mein saaf offer"],
         "note": "Website galat vs sahi: slow site aur chhupa offer galat, tez site aur saaf offer sahi."},
    ],
    "marketing": [
        {"layout": "list", "headline": "Instagram page ka simple plan", "points": ["Hafte mein 3 posts", "1 reel zaroor", "Har comment ka jawab do"],
         "note": "Instagram ka simple plan: hafte mein 3 posts, 1 reel, aur har comment ka jawab."},
        {"layout": "statement", "headline": "Roz nahi, regular post karo", "sub": "Ek fixed time aur ek simple plan. Itna kaafi hai page ko zinda dikhane ke liye.",
         "note": "Roz nahi, regular post karo: ek fixed time aur simple plan se page zinda rehta hai."},
    ],
    "brand": [
        {"layout": "list", "headline": "Brand ke 3 pillars", "points": ["Ek jaisa logo aur colours", "Ek saaf promise", "Har jagah same tone"],
         "note": "Brand ke 3 pillars: ek jaisa logo aur colours, ek saaf promise, har jagah same tone."},
        {"layout": "statement", "headline": "Log bharosa kharidte hain", "sub": "Saaf photo, same style aur time par jawab. Yehi chhoti cheezein brand ko bada banati hain.",
         "note": "Log product nahi bharosa kharidte hain: saaf photo, same style, time par jawab."},
    ],
    "marketplace": [
        {"layout": "list", "headline": "Listing ke 3 rules", "points": ["Saaf white background photo", "Title mein sahi keyword", "Poori details bharo"],
         "note": "Amazon Flipkart Meesho listing ke 3 rules: saaf photo, title mein keyword, poori details."},
        {"layout": "versus", "headline": "Listing: galat vs sahi", "wrong": ["Dhundhli photo", "Title mein keyword nahi"], "right": ["Saaf, roshan photo", "Title mein customer ka search word"],
         "note": "Listing galat vs sahi: dhundhli photo aur bina keyword title galat, saaf photo aur keyword wala title sahi."},
    ],
    "shop": [
        {"layout": "list", "headline": "Dukaan ke board ke 3 rules", "points": ["Door se padha jaye", "Raat mein bhi light", "Naam aur kaam dono likho"],
         "note": "Dukaan ke board ke 3 rules: door se dikhe, raat mein light, naam aur kaam dono."},
        {"layout": "statement", "headline": "Packaging bhi marketing hai", "sub": "Dabba kholte waqt aapka brand customer ke haath mein hota hai. Wahi yaad rehta hai.",
         "note": "Packaging bhi marketing hai: customer dabba kholta hai to brand haath mein hota hai."},
    ],
    "story": [
        {"layout": "list", "headline": "Hamara kaam ka tareeka", "points": ["Baat: aapka business samajhte hain", "Plan: scope, time aur price", "Build aur Launch"],
         "note": "Scaleara ka tareeka: baat, plan (scope, time, price), phir build aur launch."},
        {"layout": "statement", "headline": "Growth ek plan se aati hai", "sub": "Sab kuch ek saath nahi. Pehle ek cheez achhe se, phir agli.",
         "note": "Growth ek plan se aati hai: pehle ek cheez achhe se, phir agli."},
    ],
}

# scene: screen (big, Latin Hinglish), sub (small), voice (Devanagari Hindi, one sentence)
REELS = {
    "website": {"note": "Website se orders nahi aate? 3 galtiyan: slow loading, saaf offer nahi, button nahi.", "scenes": [
        {"screen": "Website se orders nahi aate?", "sub": "3 galtiyan dekho", "voice": "क्या आपकी वेबसाइट से ऑर्डर नहीं आ रहे? ये तीन गलतियाँ देखिए।"},
        {"screen": "Slow loading", "sub": "Customer 5 second mein chala jata hai", "voice": "पहली गलती, साइट धीमी खुलती है। ग्राहक पाँच सेकंड में चला जाता है।"},
        {"screen": "Offer saaf nahi", "sub": "Pehli screen par batao kya bechte ho", "voice": "दूसरी गलती, पहली स्क्रीन पर पता ही नहीं चलता कि आप क्या बेचते हैं।"},
        {"screen": "Button nahi", "sub": "Call ya WhatsApp saamne rakho", "voice": "तीसरी गलती, कॉल या व्हाट्सऐप का बटन नहीं है। ग्राहक बात कैसे करे?"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "अपनी वेबसाइट बनवाने के लिए स्केलियारा को व्हाट्सऐप करें।"}]},
    "marketing": {"note": "Instagram page nahi chal raha? 3 wajah: post regular nahi, hook kamzor, comments ka jawab nahi.", "scenes": [
        {"screen": "Instagram page nahi chal raha?", "sub": "Ye 3 wajah ho sakti hain", "voice": "इंस्टाग्राम पेज नहीं चल रहा? ये तीन वजह हो सकती हैं।"},
        {"screen": "Post regular nahi", "sub": "Hafte mein 3 posts aur 1 reel", "voice": "पहली वजह, पोस्ट रेगुलर नहीं होती। हफ़्ते में तीन पोस्ट और एक रील रखिए।"},
        {"screen": "Hook kamzor", "sub": "Pehli line se ruko ya scroll", "voice": "दूसरी वजह, पहली लाइन कमज़ोर है। उसी से लोग रुकते हैं या आगे बढ़ जाते हैं।"},
        {"screen": "Reply nahi", "sub": "Comment ka jawab free marketing hai", "voice": "तीसरी वजह, कमेंट का जवाब नहीं देते। जवाब देना फ्री मार्केटिंग है।"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "आपका पेज हम संभालें? स्केलियारा को व्हाट्सऐप करें।"}]},
    "brand": {"note": "Brand kaise banta hai? 3 cheezein: ek jaisa look, ek saaf promise, har jagah same tone.", "scenes": [
        {"screen": "Brand kaise banta hai?", "sub": "3 simple cheezein", "voice": "ब्रांड कैसे बनता है? तीन आसान चीज़ें।"},
        {"screen": "Ek jaisa look", "sub": "Logo aur colours har jagah same", "voice": "पहली चीज़, लोगो और रंग हर जगह एक जैसे रखिए।"},
        {"screen": "Ek saaf promise", "sub": "Aap kya dete ho, ek line mein", "voice": "दूसरी चीज़, एक लाइन में साफ़ बताइए कि आप क्या देते हैं।"},
        {"screen": "Same tone", "sub": "Post, reply, packaging sab mein", "voice": "तीसरी चीज़, पोस्ट, जवाब और पैकेजिंग, सब में एक जैसी भाषा।"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "अपना ब्रांड बनाना है? स्केलियारा को व्हाट्सऐप करें।"}]},
    "marketplace": {"note": "Marketplace par sale nahi? 3 cheezein: saaf photo, title mein keyword, poori details.", "scenes": [
        {"screen": "Amazon par sale nahi?", "sub": "Listing mein ye 3 check karo", "voice": "अमेज़न या फ्लिपकार्ट पर सेल नहीं आ रही? अपनी लिस्टिंग में ये तीन चीज़ें देखिए।"},
        {"screen": "Saaf photo", "sub": "White background, poora product", "voice": "पहली चीज़, साफ़ फोटो। सफ़ेद बैकग्राउंड और पूरा प्रोडक्ट दिखे।"},
        {"screen": "Title mein keyword", "sub": "Jo customer search karta hai", "voice": "दूसरी चीज़, टाइटल में वही शब्द रखिए जो ग्राहक सर्च करता है।"},
        {"screen": "Poori details", "sub": "Size, material, use", "voice": "तीसरी चीज़, पूरी जानकारी भरिए, साइज़, मटेरियल और इस्तेमाल।"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "सेलर अकाउंट और लिस्टिंग हम बना देंगे। स्केलियारा को व्हाट्सऐप करें।"}]},
    "shop": {"note": "Dukaan par zyada customer kaise aayein? Board, QR standee aur packaging.", "scenes": [
        {"screen": "Dukaan par zyada customer?", "sub": "3 chhote badlav", "voice": "दुकान पर ज़्यादा ग्राहक कैसे आएँ? तीन छोटे बदलाव।"},
        {"screen": "Saaf board", "sub": "Door se padha jaye, raat mein light", "voice": "पहला, साफ़ बोर्ड। दूर से पढ़ा जाए और रात में भी दिखे।"},
        {"screen": "QR standee", "sub": "Payment mein jhanjhat nahi", "voice": "दूसरा, काउंटर पर क्यूआर स्टैंडी। पेमेंट में कोई झंझट नहीं।"},
        {"screen": "Achhi packaging", "sub": "Dabba bhi marketing hai", "voice": "तीसरा, अच्छी पैकेजिंग। डिब्बा भी मार्केटिंग है।"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "दुकान का लुक बदलना है? स्केलियारा को व्हाट्सऐप करें।"}]},
    "story": {"note": "Naya project kaise shuru hota hai: Baat, Plan, Build aur Launch.", "scenes": [
        {"screen": "Project kaise shuru hota hai?", "sub": "Hamara 4 step tareeka", "voice": "हमारे साथ प्रोजेक्ट कैसे शुरू होता है? चार आसान स्टेप।"},
        {"screen": "1. Baat", "sub": "Call ya WhatsApp par", "voice": "पहला स्टेप, बात। कॉल या व्हाट्सऐप पर आपका बिज़नेस समझते हैं।"},
        {"screen": "2. Plan", "sub": "Scope, time, price. Koi hidden charge nahi", "voice": "दूसरा स्टेप, प्लान। स्कोप, टाइम और कीमत, कोई छुपा चार्ज नहीं।"},
        {"screen": "3. Build aur Launch", "sub": "Progress shuru se dikhate hain", "voice": "तीसरा स्टेप, बिल्ड और लॉन्च। काम बीच में दिखाते रहते हैं।"},
        {"screen": "Scaleara", "sub": "WhatsApp karo, link bio mein", "voice": "अपने ब्रांड को आगे बढ़ाइए। स्केलियारा को व्हाट्सऐप करें।"}]},
}

# v5.24: banks for the two pillars that are used only while they are true (an open lucky draw / something new on the website). Kept apart from PHOTOS/REELS,
# which are the daily rotation. No prices, no numbers, no winner names: the live facts only reach the AI path (WEBSITE LIVE NOW).
LIVE_PHOTOS = {
    "luckydraw": [
        {"layout": "list", "headline": "Free demo jeetne ke 4 steps", "points": ["Page ko follow karo", "Reel ko like karo", "Reel par comment karo", "Website par free form bharo"],
         "note": "Lucky draw: free demo jeetne ke 4 steps. Follow, like, comment, phir website par free entry form. Link bio mein."},
        {"layout": "statement", "headline": "Har hafte ek FREE demo", "sub": "Entry bilkul free hai. Har hafte ek winner chuna jata hai. Link bio mein.",
         "note": "Lucky draw: har hafte ek winner ko free demo. Entry free hai, link bio mein."},
    ],
    "site": [
        {"layout": "statement", "headline": "Website par naya kya hai?", "sub": "Plans, hamare kaam aur is hafte ka lucky draw. Sab ek jagah, link bio mein.",
         "note": "Website par naya kya hai: plans, hamare kaam aur lucky draw. Link bio mein."},
        {"layout": "list", "headline": "Hamari website par milega", "points": ["Simple plans aur saaf price", "Hamare kaam ke examples", "Hafte ka free demo lucky draw"],
         "note": "Website par milega: simple plans, hamare kaam ke examples aur hafte ka free demo lucky draw."},
    ],
}
LIVE_REELS = {
    "luckydraw": {"note": "Lucky draw: har hafte ek winner ko free demo. Follow, like, comment karo aur website par free form bharo.", "scenes": [
        {"screen": "Free demo jeetna hai?", "sub": "Har hafte ek winner", "voice": "क्या आप फ्री डेमो जीतना चाहते हैं? हर हफ़्ते एक विजेता चुना जाता है।"},
        {"screen": "Page follow karo", "sub": "Pehla step", "voice": "पहला काम, हमारे पेज को फ़ॉलो कीजिए।"},
        {"screen": "Like aur comment", "sub": "Is reel par", "voice": "दूसरा काम, इस रील को लाइक और कमेंट कीजिए।"},
        {"screen": "Website par form", "sub": "Entry bilkul free", "voice": "तीसरा काम, वेबसाइट पर फ्री एंट्री फ़ॉर्म भरिए। लिंक बायो में है।"},
        {"screen": "Scaleara", "sub": "Free entry, link bio mein", "voice": "एंट्री बिल्कुल फ्री है। स्केलियारा के साथ अपना डेमो जीतिए।"}]},
    "site": {"note": "Website par naya kya hai: plans, hamare kaam aur is hafte ka lucky draw. Link bio mein.", "scenes": [
        {"screen": "Website par naya kya?", "sub": "Ek nazar mein", "voice": "हमारी वेबसाइट पर इस वक़्त क्या चल रहा है? एक नज़र देखिए।"},
        {"screen": "Plans saaf price", "sub": "Koi hidden charge nahi", "voice": "आसान प्लान और साफ़ कीमत, कोई छिपा खर्च नहीं।"},
        {"screen": "Hamare kaam", "sub": "Examples dekho", "voice": "हमारे काम के उदाहरण भी वहीं देख सकते हैं।"},
        {"screen": "Hafte ka lucky draw", "sub": "Free demo jeeto", "voice": "और हर हफ़्ते एक फ्री डेमो का लकी ड्रॉ भी चलता है।"},
        {"screen": "Scaleara", "sub": "Link bio mein", "voice": "सब कुछ एक जगह, लिंक बायो में है।"}]},
}


# Fictional business stories (no real client, no numbers, no results). Used when every AI is busy. who: raju = local shop owner, meera = small online seller, ara = ScaleAra's guide.
def _sc(who, emotion, screen, sub, bubble, voice):
    return {"who": who, "emotion": emotion, "screen": screen, "sub": sub, "bubble": bubble, "voice": voice}


STORIES = {
    "dukaan_online": {"note": "Kahani: Raju bhaiya ki dukaan achhi thi par online koi dhundh nahi paata tha. Simple website aur WhatsApp button se customer ko raasta mila.", "scenes": [
        _sc("raju", "worried", "Dukaan achhi, customer kam", "Raju bhaiya ki kahani", "Kaam toh achha hai, log aate kyun nahi?", "राजू भैया की दुकान बहुत अच्छी थी, लेकिन ग्राहक रोज़ कम होते जा रहे थे।"),
        _sc("raju", "thinking", "Phone mein dhundha", "Kuch nahi mila", "Google par meri dukaan hai hi nahi!", "एक दिन उन्होंने फोन में अपनी दुकान ढूँढी, और वहाँ कुछ भी नहीं मिला।"),
        _sc("ara", "happy", "Ara ne bataya", "Simple website + WhatsApp", "Chhoti website, bada farak.", "आरा ने समझाया, एक छोटी सी वेबसाइट और व्हाट्सऐप बटन से ग्राहक सीधे बात कर सकते हैं।"),
        _sc("raju", "happy", "Ab log dhundh lete hain", "Call aur message aane lage", "Ab toh phone baajta rehta hai!", "अब लोग फोन पर दुकान ढूँढते हैं, और राजू भैया को कॉल और मैसेज आने लगे।"),
        _sc("ara", "happy", "ScaleAra", "WhatsApp karo, link bio mein", "", "आपकी दुकान भी ऑनलाइन दिखनी चाहिए। स्केल आरा को व्हाट्सऐप करें।")]},
    "meera_listing": {"note": "Kahani: Meera ke products marketplace par the par bik nahi rahe the. Saaf photo aur sahi keyword ne listing sudhari.", "scenes": [
        _sc("meera", "worried", "Listing hai, sale nahi", "Meera ki kahani", "Products toh daale, order kahan hain?", "मीरा ने अपने प्रोडक्ट मार्केटप्लेस पर डाले, लेकिन ऑर्डर नहीं आ रहे थे।"),
        _sc("meera", "thinking", "Photo dhundhli, title adhura", "Customer kya search kare?", "Mera title kisi ko samajh nahi aata.", "फोटो धुंधली थी और टाइटल में वो शब्द ही नहीं थे जो ग्राहक सर्च करता है।"),
        _sc("ara", "happy", "Ara ka tip", "Saaf photo, sahi keyword", "Pehle photo aur title sudharo.", "आरा ने कहा, साफ़ फोटो लगाइए और टाइटल में वही शब्द रखिए जो ग्राहक सर्च करता है।"),
        _sc("meera", "surprised", "Listing badal gayi", "Ab sab kuch saaf dikhta hai", "Ab mera product alag dikhta hai!", "मीरा ने लिस्टिंग सुधारी, और अब उनका प्रोडक्ट बाकियों से अलग दिखने लगा।"),
        _sc("ara", "happy", "ScaleAra", "WhatsApp karo, link bio mein", "", "सेलर अकाउंट और लिस्टिंग हम संभाल देंगे। स्केल आरा को व्हाट्सऐप करें।")]},
    "raju_board": {"note": "Kahani: Raju bhaiya ka board door se padha nahi jata tha. Saaf board aur QR standee se dukaan ka look badla.", "scenes": [
        _sc("raju", "worried", "Board se log guzar jaate", "Raju bhaiya ki doosri kahani", "Log paas se nikal jaate hain!", "राजू भैया की दुकान के सामने से लोग रोज़ गुज़रते थे, पर अंदर कोई नहीं आता था।"),
        _sc("raju", "thinking", "Board padha hi nahi jata", "Door se kuch dikhta nahi", "Naam hi saaf nahi dikhta.", "वजह थी बोर्ड। दूर से नाम पढ़ा ही नहीं जाता था, और रात में दिखता भी नहीं था।"),
        _sc("ara", "happy", "Ara ne sujhaya", "Saaf board + QR standee", "Board saaf, payment aasaan.", "आरा ने सुझाया, साफ़ बोर्ड लगाइए और काउंटर पर क्यूआर स्टैंडी रखिए।"),
        _sc("raju", "happy", "Dukaan ka naya look", "Pehli nazar mein bharosa", "Ab dukaan alag hi dikhti hai!", "दुकान का नया लुक देखकर लोग रुकने लगे, और पेमेंट भी आसान हो गया।"),
        _sc("ara", "happy", "ScaleAra", "WhatsApp karo, link bio mein", "", "दुकान का लुक बदलना है? स्केल आरा को व्हाट्सऐप करें।")]},
}
