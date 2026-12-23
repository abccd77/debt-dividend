# Local Backend & Analytics Dashboard (`server/`)

Zero-dependency Python 3 stdlib HTTP + SQLite (WAL mode) backend bound **strictly to `127.0.0.1`** for private local play-testing, atomic single-claim enforcement, unique virtual liability draws, live leaderboard, and the `/admin` analytics dashboard.

## Quick Start (EN / 中文)

```bash
# Start local server (binds strictly to 127.0.0.1:8787)
python3 server/app.py --port 8787

# Optional: protect /admin with a local token
ADMIN_TOKEN=my-local-secret python3 server/app.py --port 8787
```

- **Frontend App**: `http://127.0.0.1:8787/` (append `?demo=1` for local re-wrap testing)
- **Local Analytics Dashboard**: `http://127.0.0.1:8787/admin` (if `ADMIN_TOKEN` is set, open `/admin?token=my-local-secret`)
- **Stop Server**: Press `Ctrl+C`
- **Reset Data**: Click **清空本地测试数据** in `/admin` or delete `server/data/debt_dividend.db`

## Privacy & Integrity Guarantees

- **Strict `127.0.0.1` binding**: Never listens on `0.0.0.0` by default.
- **Hard 1-Claim Lock**: Deduplicates via `HttpOnly; SameSite=Lax` cookie (`dd_vid`) + `clientToken` SHA-256 hash in SQLite `BEGIN IMMEDIATE` transactions (clearing `localStorage` still returns the exact same locked certificate!).
- **Zero Raw IP / Zero PII**: Daily salted SHA-256 IP hashing (`server/data/.salt`); any request containing personal fields (`name`, `phone`, `email`, `idCard`, `bankCard`, `address`) is rejected with HTTP `400`.
