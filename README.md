# 2026 Christmas Gift for Chinese Kids · 中国孩子的圣诞礼物

> American kids got SpaceX shares from Elon Musk this Christmas — Chinese kids have their own special holiday gift envelope too.

**[Open & Claim Your Gift (Live)](https://abccd77.github.io/debt-dividend/)** · **[中文说明](./README.zh-CN.md)**

![2026 Holiday Gift Envelope](assets/demo/v8-desktop-unclaimed.png)

## Highlights

- **Zero-Spoiler Holiday Envelope**: Enter your name to unwrap your 2026 Christmas gift directly—no spoilers before you open it.
- **One Claim Per Person**: Enforced on both client and backend so each person receives one unique keepsake certificate.
- **Live Flowing Leaderboard**: Every claim is persisted to Cloudflare D1 and displayed in a continuously scrolling leaderboard with real-time totals.
- **HD PNG Share Cards**: Pure client-side Canvas 2D export in `16:9` (`1200×675`) and `4:5` (`1200×1500`), zero external CDNs.
- **Zero-Dependency Stack**: Static frontend (`site/`) + Cloudflare Worker & D1 (`worker/`) + optional local Python/SQLite server (`server/`).

## Quick Local Run

```bash
python3 server/app.py --port 8787
# Open http://127.0.0.1:8787/
```

## Disclaimer & License

Open-source interactive holiday web demo for entertainment only—not a real financial product and collects zero personal privacy data. Licensed under [MIT](./LICENSE).
