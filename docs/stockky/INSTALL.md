# Stockky side: KIRA read-only router + push (apply by hand, review first)

Stockky handles REAL money. Nothing here has been run against your repo. Read `CHANGELOG.md` first (README rule for money paths).

1. Decide where the router lives: **api-gateway** (public URL becomes `/api/kira/...`, set `STOCKKY_KIRA_PREFIX=/api/kira`) or **real-trade-service** (`/realtrade/kira/...`, set `STOCKKY_KIRA_PREFIX=/realtrade/kira`). Read the code and pick the one that already has safe read access to positions.
2. Copy `kira_router.py` into that service as its own file; `app.include_router(router)`. Wire the four `_load_*` stubs to EXISTING read functions only. Use a read-only DB connection.
3. Add `KIRA_READ_KEY` (long random, same value as the KIRA Worker secret) to that service's env in `docker compose`.
4. nginx: add `limit_req` for the `/kira` path.
5. Copy `kira_push.py`; call `push_to_kira(...)` next to the existing Telegram alert in `watchlist_moves` / `pattern_alerts`. Env: `KIRA_HOOK_URL`, `STOCK_WEBHOOK_SECRET` (same as KIRA's).
6. Add one CHANGELOG.md bullet, e.g.: `- Added read-only /kira/* router (GET only, KIRA_READ_KEY, no trading writes) and signed push sink to KIRA.`
7. Verify from your laptop:
```bash
curl -s -H "x-kira-key: <KEY>" https://stockky.duckdns.org/api/kira/health        # {"ok":true,"as_of":...}
curl -s https://stockky.duckdns.org/api/kira/health                               # must be 401
curl -s -X POST -H "x-kira-key: <KEY>" https://stockky.duckdns.org/api/kira/portfolio -o /dev/null -w "%{http_code}"   # must be 405
```
Never put Stockky's admin password or JWT anywhere in KIRA.
