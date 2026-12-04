#!/bin/bash
# चलाने से पहले: pip install playwright && playwright install chromium
# हर टेस्ट में URL ऊपर की लाइन में है; ज़रूरत हो तो index.html का सही रास्ता डालें।
for t in smoke streak pas resume eve fc med med2 med3 t45 vo rt wk big.test acc acc2 cel td xss robust sweep con con_eve tgt perf; do echo "== $t"; python3 $t.py 2>&1 | grep -v "^PASS" | tail -3; done
