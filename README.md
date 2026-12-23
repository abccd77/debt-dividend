# debt-dividend

> **「这将是众多赠礼中的第一份（负的）」** · **“The first of many gifts (negative).”**

A zero-dependency, two-stage **Zero-Spoiler Holiday Gift Envelope → Pure-Black Satirical Liability Certificate** web app, HD PNG share-card exporter (`16:9` & `4:5`), local `127.0.0.1` SQLite backend + `/admin` dashboard (`server/`), optional Cloudflare Worker D1 reference (`worker/`), and reusable Agent Skill (`SKILL.md`).

**[中文文档 (README.zh-CN.md)](./README.zh-CN.md)** · **[Live Demo (`GitHub Pages`)](https://abccd77.github.io/debt-dividend/)**

![debt-dividend v8 demo](assets/demo/v8-demo.gif)

| Stage 1 · Zero-Spoiler Holiday Envelope | Stage 2 · Satirical Liability Certificate (`3333.HK`) |
| --- | --- |
| ![Sealed gift envelope](assets/demo/v8-desktop-unclaimed.png) | ![Unwrapped liability certificate](assets/demo/v8-desktop-claimed.png) |

| Leaderboard (`负债榜`) | Mobile 390px Responsive |
| --- | --- |
| ![Leaderboard](assets/demo/v8-scroll-leaderboard.png) | ![Mobile 390px](assets/demo/v8-mobile-390.png) |

| 16:9 Share Card (`1200×675`) | 4:5 Share Card (`1200×1500`) |
| --- | --- |
| ![16:9 Share Card](assets/demo/v8-share-card-16x9.png) | ![4:5 Share Card](assets/demo/v8-share-card-4x5.png) |

## Key Features

- **Zero-Spoiler Stage 1**: Matte obsidian (`#0B0D11`) holiday gift envelope keeps the plot twist hidden until unwrap, with a single primary Star-and-unwrap prompt linking directly to `https://github.com/abccd77/debt-dividend`.
- **Stage 2 Reveal & Satirical Ledger**: Unwraps into the `3333.HK` fictional certificate card with a unique virtual liability share, witty tier badge, checked serial (`EG-2026-XXXXX-XX`), **100.00% reconciled 4-row HKEX 2023 Interim Report liability ledger**, and side-by-side comparison against the Dec 2026 Trump Accounts / SpaceX benchmark.
- **One-Click HD PNG Share Cards**: Pure client-side Canvas 2D export in `16:9` (`1200×675`) and `4:5` (`1200×1500`) with zero external CDNs or QR codes.
- **Locked Official Bilibili Embed (Zero Audio Binaries)**: Stage 1 uses a gentle public-domain *Jingle Bells* Web Audio music-box synth (muted/toggleable). On unwrap, Stage 2 mounts the official Bilibili player `<iframe>` (`BV1sTgo6cE9t`, `t=12`) with a direct fallback link and zero bundled MP3/WAV/M4A files.
- **Honest Deployment Modes**:
  - **GitHub Pages (`site/`)**: Pure static frontend; shows honest local status until an optional `statsEndpoint` is configured (no fabricated online visitor counts). Normal visitors do not see a reset button (`?demo=1` reveals local debug reset).
  - **Local Full Backend (`server/app.py`)**: Strictly `127.0.0.1` Python 3 + SQLite WAL server with `HttpOnly` cookie + token-hash deduplication, live leaderboard, and `/admin` dashboard.
  - **Optional Cloudflare Worker (`worker/`)**: D1 schema and Worker reference (`POST /api/claim`, `GET /api/me`, `GET /api/leaderboard`, `POST /api/event`, `GET /api/stats`) for cross-device persistence.

## Quick Local Play-Test (Full Backend + `/admin`)

```bash
python3 server/app.py --port 8787
# Open http://127.0.0.1:8787/        (app)
# Open http://127.0.0.1:8787/admin   (local analytics dashboard)
```

## Verified Public Data Sources (100.00% Reconciled)

| HKEX 2023 Interim Liability Component | Disclosed Total | Weight | Per-Capita Ref (0–14岁 `212.76M`) |
| --- | --- | --- | --- |
| Trade & Other Payables | `RMB 1,056.57B` | `44.24%` | `¥4,966` |
| Borrowings | `RMB 624.77B` | `26.16%` | `¥2,937` |
| Contract Liabilities | `RMB 603.98B` | `25.29%` | `¥2,839` |
| Other Liabilities (Tax, Leases & Misc.) | `RMB 102.88B` | `4.31%` | `¥483` |
| **Total Disclosed Liabilities** | **`RMB 2,388.20B`** | **`100.00%`** | **`¥11,225`** |

- **China Evergrande Group 2023 Interim Report** ([HKEX PDF `2023092601483`](https://www1.hkexnews.hk/listedco/listconews/sehk/2023/0926/2023092601483.pdf), as at 30 June 2023).
- **China NBS 2025 Statistical Communiqué** (year-end 2025): Ages 0–14 `212.76M` (`15.1%`, `≈ ¥11,225`), Ages 0–15 `230.15M` (`16.4%`, `≈ ¥10,377`), Total Population `1,404.89M` (`≈ ¥1,700`).
- **U.S. Trump Accounts / SpaceX Benchmark** (Dec 21, 2026): 2 SpaceX shares (`~$303.54`) into `>9M (~9.2M)` claimed accounts + Treasury `$1,000` seed.
- Bundled font: `Instrument Serif` (SIL Open Font License 1.1) at `site/assets/InstrumentSerif-Regular.ttf`.

## Disclaimer & License

**Parody / satirical front-end demo only — not a real financial product, offering, or debt obligation.** Zero PII collected. Licensed under [MIT](./LICENSE).
