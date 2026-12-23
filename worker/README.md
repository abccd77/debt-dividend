# Cloudflare Worker + D1 免费后端部署指南（3 步上线全局累计负债榜）

本目录提供 5 个接口的无服务器后端（`GET /api/me`、`POST /api/event`、`POST /api/claim`、`GET /api/leaderboard`、`GET /api/stats`），基于 **Cloudflare Workers + D1** 免费额度即可支撑全局累计排行与单人防重领。领取不再需要 GitHub 登录或 Star 校验。

> **说明**：当 `site/config.json` 中 `statsEndpoint` 为空字符串 `""` 时，GitHub Pages 纯静态站点会自动进入诚实的本地演示模式（不会伪造跨设备榜单）。部署完 Worker 后填入 `statsEndpoint` 即可启用真实跨设备累计榜单。

## 3 步部署

```bash
# 1. 创建免费 D1 数据库并导入表结构（记下输出的 database_id）
npx wrangler d1 create debt-dividend-db
npx wrangler d1 execute debt-dividend-db --remote --file=./worker/schema.sql

# 2. 复制配置并填入 database_id + 你的 Pages 域名（https://abccd77.github.io）
cp worker/wrangler.toml.example worker/wrangler.toml
npx wrangler secret put IP_HASH_SALT

# 3. 发布 Worker，并将返回的 https://*.workers.dev 填入 site/config.json 与 site/config.js 的 statsEndpoint
npx wrangler deploy --config worker/wrangler.toml
```

已有生产库 `debt-dividend-db` 时，请再执行一次 `worker/schema.sql`。其中 `ALTER TABLE claims ADD COLUMN ip_hash TEXT` 若提示 `duplicate column name`，说明该列已经存在，可忽略。Worker 启动后也会用同样的幂等语句补齐缺失列，保证旧库可继续读写。

## 领取规则

- 前端必须填写非空姓名（去空格后 1–16 字）。缺少姓名时接口返回 HTTP 400，错误信息为 `请先填写姓名`。
- 同一设备标识（`X-Client-Token` / `clientToken` 的加盐哈希）或同一稳定 IP 哈希再次领取时，不会新增记录，并返回已有凭证，同时带上 `每人只能领取一次`。
- 每次有效领取都会写入 D1 `claims`，并累加 `counters` 中的 `total_claims` 与 `total_amount_fen`。`GET /api/leaderboard` 与 `GET /api/stats` 返回累计人数和累计金额。
- 不保存原始 IP，只保存加盐 SHA-256 哈希。
