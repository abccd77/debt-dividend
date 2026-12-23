# Cloudflare Worker + D1 免费后端部署指南（3 步上线全局累计负债榜）

本目录提供与本地 `server/app.py` 完全一致的 5 接口无服务器后端（`GET /api/me`、`POST /api/event`、`POST /api/claim`、`GET /api/leaderboard`、`GET /api/stats`），基于 **Cloudflare Workers + D1** 免费额度即可支撑全局累计排行与单设备防重领。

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

## 关于防重领的诚实边界：匿名设备级 vs GitHub OAuth

- **当前默认（零登录、零门槛）**：前端双写 `localStorage` + `SameSite=Lax` Cookie 保存匿名 UUID，服务端对 `X-Client-Token` 做加盐 SHA-256 存入 D1 `UNIQUE` 索引。**同一浏览器/设备重复点击、并发请求或刷新页面都绝对幂等（只生成 1 条记录，原编号原金额原排名）**，但清除 Cookie+缓存或换新设备会视为新访客。
- **如需跨设备强防刷**：可额外接入 **GitHub OAuth 登录校验账号 ID**（只做身份去重，**绝不做自动代点 Star**，遵守 GitHub 平台规范）。

## 可选：GitHub 登录跨设备去重 + 真实 Star 校验（默认关闭）

未配置时后端保持匿名设备去重模式，`GET /api/stats` 返回 `authEnabled: false`，前端不显示任何登录入口。

开启步骤（需仓库所有者本人在 GitHub 网页设置里创建 OAuth App）：

1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
   - Homepage URL: `https://abccd77.github.io/debt-dividend/`
   - Authorization callback URL: `https://debt-dividend-stats.debt-dividend-api.workers.dev/api/auth/github/callback`
2. 把 Client ID / Client Secret 写入 Worker secrets（不要提交到仓库）：
   `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`，可选 `SESSION_SECRET`。
3. 先执行 `worker/schema.sql` 末尾的 OAuth 迁移（新增 `github_sessions`、`oauth_states` 表和 `claims.github_user_id` 等列）。

实现要点：
- 不请求任何 OAuth scope（最小权限，只读取公开信息并确认当前用户是否 Star 了本公开仓库）。
- `state` 随机生成、服务端只存哈希、10 分钟有效、回调时一次性消费；`return_to` 严格限制在 `ALLOWED_ORIGINS`。
- 回调中实时调用 `GET /user/starred/abccd77/debt-dividend`（204 = 已 Star，404 = 未 Star），GitHub access token 用完即弃，不落库。
- 会话 token 只以加盐 SHA-256 哈希存入 `github_sessions`，2 小时过期；通过 URL fragment `#gh_session=` 回到前端。
- OAuth 开启后 `POST /api/claim` 必须带 `Authorization: Bearer <session>` 且已确认 Star，按 `github_user_id` 去重，换浏览器/设备返回同一编号与金额。
- 只做读取校验，绝不代替用户点 Star。
