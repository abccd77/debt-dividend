---
name: debt-dividend
description: Build custom satirical "Mystery Gift-Box Unwrap -> Negative-Equity / Absurd Commemorative Certificate" interactive web pages and HD PNG share cards from a JSON spec. Always enforces clear satire disclaimers, zero fake global counters, single-claim browser locking, and zero PII collection.
---

# debt-dividend · Gift-Box Twist Satirical Certificate Skill

Create bespoke, zero-dependency **Mystery Gift-Box Unwrap → Commemorative Parody Certificate** web apps and HD PNG share cards for fictional characters, startup gags, friend-group jokes, or public corporate balance-sheet comparisons.

> **中文简介**：一键生成「圣诞/节日神秘礼盒拆箱 → 反转揭晓负权益/荒诞纪念凭证」双阶段整活单页与高清 PNG 分享卡；内置同一浏览器单次拆箱锁、零假数据铁律、零个人信息采集校验与强制讽刺免责声明。

## Mandatory Compliance Guardrails (Never Violate)

1. **Clear Satire Disclaimer**: Every generated page AND exported PNG MUST carry an unmistakable disclaimer (e.g., `纯属虚构整活 / 讽刺演示，非真实金融产品或债务凭证` or `Parody / satirical demo only — not a real financial product or debt obligation`).
2. **Never Imitate Official Portals**: Never mimic any real government website, tax authority, ministry, or bank login screen. Use editorial commemorative / private-wealth-parody aesthetics only.
3. **Zero PII Collection**: Never ask for real names, phone numbers, ID numbers, bank cards, addresses, or logins. Optional fictional aliases remain strictly local in the browser.
4. **Zero Fake Counters**: Never hardcode fabricated visitor counts or fake claim numbers. Either display an honest static-mode notice or connect a real backend (see `worker/`).
5. **Zero External CDNs**: Generated HTML pages must work 100% offline with zero third-party scripts, fonts, or trackers.

## Quick Usage (CLI Builder)

```bash
# Build from the bundled fictional startup parody spec
python3 scripts/build_template.py \
  --spec examples/fictional-startup.json \
  --html out/fictional-startup.html

# Build from the Evergrande public-filing parody spec
python3 scripts/build_template.py \
  --spec examples/evergrande-zh.json \
  --html out/evergrande-zh.html
```

## JSON Spec Schema

```json
{
  "lang": "zh-CN",
  "title": "2026 圣诞神秘礼盒 · 虚构创业公司负期权凭证",
  "bait_eyebrow": "2026 圣诞特别赠礼",
  "bait_headline": "别人家发年终奖，你收到一份神秘创始礼盒",
  "bait_cta": "拆开圣诞礼物",
  "reveal_eyebrow": "拆箱揭晓 · 纪念版",
  "reveal_punchline": "这将是众多画饼中的第一张",
  "benchmark_label": "真实对照：邻家大厂年终奖",
  "benchmark_value": "+¥88,888",
  "parody_label": "虚构均摊：某 PPT 独角兽待填补算力账单",
  "parody_amount": "−¥4,096",
  "formula_note": "虚构账单 ¥409,600 ÷ 100 位虚拟联合创始人",
  "serial_prefix": "GAG-2026",
  "perks": [
    "无限续杯咖啡机旁站票 × 1",
    "16:9 宽屏上市敲钟想象权 × 1"
  ],
  "disclaimer": "纯属虚构整活 / 讽刺演示，非真实金融产品或债务凭证"
}
```

## Engraved Certificate Visual Architecture

The flagship `site/` app showcases the full museum-grade commemorative specimen format:
- **Zero-Spoiler Stage 1**: Dark-luxury holiday ambiance (bokeh, pine motifs, 3D-tilt glass-gold gift box) that keeps the twist hidden until unwrap.
- **Engraved Stock/Bond Certificate**: Double-layer harmonic Guilloché border, 4 ornate corner rosettes, 4% diagonal watermark, **100.00% reconciled 4-row ledger + stacked bar**, fictional embossed scalloped gold seal (`NON-BINDING`), decorative vector serial barcode (`NOT A PAYMENT INSTRUMENT`, zero QR code), and a **perforated detachable coupon stub** for the blind-box gag perk.
- **Local Backend (`server/app.py`)**: Strictly `127.0.0.1` Python 3 stdlib + SQLite WAL backend with atomic sequential serials, unique drawn virtual shares, live leaderboard, and `/admin` analytics dashboard.

## Extending with Real Anonymous CTR Analytics

To upgrade the main `site/` app from static mode to live anonymous CTR tracking (`claim_click / page_view`) and sequential serials, deploy `worker/` to Cloudflare Workers + D1 and set `statsEndpoint` in `site/config.js`. See `worker/README.md`.
