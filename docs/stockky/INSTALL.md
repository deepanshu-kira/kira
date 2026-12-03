# Stockky se KIRA jodna

Code dono taraf likha ja chuka hai. Stockky: Round 718 (E738). Router sirf GET hai. `/portfolio` aur `/today` Real Trade ke REAL aankde dete hain, `/scalp` Position Stocks ki khuli positions.
Asli server par abhi kuch nahi chala, isliye har step ke baad check karo. Deploy market band hone ke baad karo.

## 1. Do keys banao (ek baar)
```bash
openssl rand -hex 32   # KIRA_READ_KEY
openssl rand -hex 32   # STOCK_WEBHOOK_SECRET
```

## 2. Stockky VM
Pehle `bash scripts/gates_daily.sh` (container dobara banne par purane logs chale jaate hain). Naya code VM par lao, phir `.env` mein:
```
KIRA_READ_KEY=<pehli key>
STOCK_WEBHOOK_SECRET=<doosri key>
KIRA_HOOK_URL=https://kira.deepanshu-kira.workers.dev/hooks/stock
```
```bash
docker compose up -d --build real-trade-service notification-scheduler-service
```
nginx: dhyan se. Yeh repo wali file host ki file ko poora badal deti hai, isliye pehle farq dekho aur backup lo.
```bash
diff /etc/nginx/sites-available/stockky deploy/nginx-stockky.conf
sudo cp /etc/nginx/sites-available/stockky ~/nginx-stockky.backup
sudo cp deploy/nginx-stockky.conf /etc/nginx/sites-available/stockky
sudo nginx -t && sudo systemctl reload nginx
```
Agar diff mein `/realtrade/kira` ke alawa bhi farq dikhe, to poori file copy mat karo; sirf `limit_req_zone ... stockky_kira` line aur `location /realtrade/kira/` block haath se jodo.

## 3. KIRA (laptop)
```bash
npx wrangler secret put STOCKKY_BASE_URL        # https://stockky.duckdns.org
npx wrangler secret put KIRA_READ_KEY
npx wrangler secret put STOCK_WEBHOOK_SECRET
npm run db:remote
npx wrangler deploy
```

## 4. Check
```bash
curl -s -H "x-kira-key: <KEY>" https://stockky.duckdns.org/realtrade/kira/health      # {"ok":true,...}
curl -s -o /dev/null -w "%{http_code}\n" https://stockky.duckdns.org/realtrade/kira/health   # 401
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "x-kira-key: <KEY>" https://stockky.duckdns.org/realtrade/kira/portfolio   # 403 (nginx); service par seedha 405
```
Telegram: `/stockky` -> "online (kira/health)", `/portfolio` -> "REAL portfolio (Stockky) | as_of: ...", phir `/today`, `/scalp`, `/quote RELIANCE`, `/alerts`, `/global`.

Push check (VM par, ek test message):
```bash
docker compose exec notification-scheduler-service python -c "import sys; sys.path.insert(0,'scheduler'); from kira_push import push_to_kira; print(push_to_kira({'type':'info','title':'test','message':'KIRA push test'}))"
```
`True` aana chahiye aur Telegram par "Stockky info" message.

## Band karna
`.env` mein `KIRA_READ_KEY` khali = routes 503. `KIRA_HOOK_URL` khali = push band. Dono ke liye wahi `docker compose up -d` dobara.

Stockky ka admin password ya JWT KIRA mein kabhi mat daalo.
