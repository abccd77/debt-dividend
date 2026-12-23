# 2026 中国孩子的圣诞礼物

> 美国孩子圣诞有马斯克送的股票，今年中国孩子也有一份专属圣诞礼物。

**[立即拆开领取（在线版）](https://abccd77.github.io/debt-dividend/)**

![2026 圣诞礼封](assets/demo/v8-desktop-unclaimed.png)

## 怎么玩

1. 打开 [在线页面](https://abccd77.github.io/debt-dividend/)，输入你的名字即可拆封。
2. 每人限领一份，拆开前不剧透，领完后会生成专属纪念凭证。
3. 所有领取记录会实时写入云端数据库，并在页面底部的流动排行榜中持续统计展示。
4. 支持一键导出 `16:9` 与 `4:5` 高清 PNG 纪念卡，直接保存分享。

## 项目结构

- `site/`：零外部依赖纯前端页面，可直接部署到 GitHub Pages。
- `worker/`：Cloudflare Worker + D1 云端统计后端，负责持久记录排行榜与一人一次领取校验。
- `server/`：本地 `127.0.0.1` Python 3 + SQLite 演示后端（含 `/admin` 面板）。

## 本地运行

```bash
python3 server/app.py --port 8787
# 打开 http://127.0.0.1:8787/
```

## 说明与协议

本项目为开源互动网页演示，仅供节日娱乐，不涉及真实金融产品，也不收集手机号、身份证号等个人隐私信息。采用 [MIT License](./LICENSE) 开源。
