/**
 * Verified public datasets, historical HKEX liabilities, dramatic random variance,
 * and pure Chinese v7 copy (zero Stage-1 spoilers, zero English toggle clutter).
 */
(function (global) {
  "use strict";

  const EVERGRANDE_TOTAL_LIABILITIES_RMB_BILLIONS = 2388.2;

  // 100.00% reconciled 4-row breakdown from China Evergrande Group 2023 Interim Report
  // (HKEX filing 2023092601483, as at 30 June 2023)
  const EVERGRANDE_BREAKDOWN_RMB_BILLIONS = Object.freeze([
    { id: "payables", amountBillions: 1056.57, sharePct: 44.24, color: "#7B8794", zh: "贸易及其他应付款项" },
    { id: "borrowings", amountBillions: 624.77, sharePct: 26.16, color: "#EE5B4D", zh: "借款（银行及其他金融机构）" },
    { id: "contract", amountBillions: 603.98, sharePct: 25.29, color: "#C6B083", zh: "合约负债（预售物业款项）" },
    { id: "other", amountBillions: 102.88, sharePct: 4.31, color: "#4E5563", zh: "其他负债（税款、租赁及其他）" }
  ]);

  // 100% primary-source verified HKEX annual & interim total liabilities (RMB billions)
  const EVERGRANDE_HISTORICAL_LIABILITIES = Object.freeze([
    { label: "2018", billions: 1571.40, filing: "HKEX 2019 AR (2020033100797)" },
    { label: "2019", billions: 1848.04, filing: "HKEX 2019 AR (2020033100797)" },
    { label: "2020", billions: 1950.73, filing: "HKEX 2021 AR (2023071700439)" },
    { label: "2021", billions: 2580.15, filing: "HKEX 2021 AR (2023071700439)" },
    { label: "2022", billions: 2437.41, filing: "HKEX 2022 AR (2023071700445)" },
    { label: "2023H1", billions: 2388.20, filing: "HKEX 2023 IR (2023092601483)" }
  ]);

  const DENOMINATOR_MODES = Object.freeze({
    "0-14": {
      id: "0-14",
      population: 212760000,
      zhLabel: "0–14岁",
      zhNote: "国家统计局 2025 年国民经济和社会发展统计公报 · 0–14岁人口 21,276 万"
    },
    "0-15": {
      id: "0-15",
      population: 229950000,
      zhLabel: "0–15岁",
      zhNote: "国家统计局 2025 年统计公报 · 0–15岁人口 22,995 万"
    },
    all: {
      id: "all",
      population: 1404890000,
      zhLabel: "全国人口",
      zhNote: "国家统计局 2025 年统计公报 · 全国年末总人口 140,489 万"
    }
  });

  const TRUMP_SPACEX = Object.freeze({
    zhLabel: "SpaceX · Trump Accounts",
    zhValue: "2 股 · $308.00",
    zhSub: "2026-12-21 存入超 900 万个美国儿童账户"
  });

  const BILIBILI_MEME = Object.freeze({
    bvid: "BV1sTgo6cE9t",
    videoUrl: "https://www.bilibili.com/video/BV1sTgo6cE9t/?t=12"
  });

  // Aligned with server/app.py dramatic variance tiers
  const TIERS = Object.freeze([
    { id: "jackpot", minFen: 5000000, zh: "天选大冤种 · 高倍暴击", tone: "crimson" },
    { id: "limited", minFen: 1800000, zh: "限量接盘位", tone: "gold" },
    { id: "decent", minFen: 600000, zh: "体面均摊员", tone: "pine" },
    { id: "passerby", minFen: 300000, zh: "路过分摊员", tone: "slate" },
    { id: "micro", minFen: 0, zh: "赛博小债主", tone: "slate" }
  ]);

  const FUN_NICKNAMES_ZH = Object.freeze([
    "圣诞幸运儿",
    "星夜拆箱客",
    "雪夜小股东",
    "麋鹿锦鲤",
    "年末欧皇",
    "冬夜收藏家",
    "热红酒品鉴师",
    "暖灯旅人"
  ]);

  function classifyTier(amountFen) {
    const fen = Math.max(0, Math.round(Number(amountFen) || 0));
    for (let i = 0; i < TIERS.length; i += 1) {
      if (fen >= TIERS[i].minFen) return TIERS[i];
    }
    return TIERS[TIERS.length - 1];
  }

  // Dramatic random liability variance (¥1,500.00 – ¥88,888.88, 10% critical hits >= ¥50,000)
  function drawLocalAmountFen() {
    const r = Math.random();
    if (r < 0.10) return Math.floor(5000000 + Math.random() * (8888888 - 5000000 + 1));
    if (r < 0.28) return Math.floor(1800001 + Math.random() * (4999999 - 1800001 + 1));
    if (r < 0.74) return Math.floor(600000 + Math.random() * (1500000 - 600000 + 1));
    return Math.floor(150000 + Math.random() * (599999 - 150000 + 1));
  }

  function computePerCapita(modeId) {
    const mode = DENOMINATOR_MODES[modeId] || DENOMINATOR_MODES["0-14"];
    const totalRmb = EVERGRANDE_TOTAL_LIABILITIES_RMB_BILLIONS * 1e9;
    const perCapita = totalRmb / mode.population;
    const breakdown = EVERGRANDE_BREAKDOWN_RMB_BILLIONS.map((item) => ({
      ...item,
      perCapitaRmb: (item.amountBillions * 1e9) / mode.population
    }));
    const history = EVERGRANDE_HISTORICAL_LIABILITIES.map((pt) => ({
      ...pt,
      perCapitaRmb: (pt.billions * 1e9) / mode.population
    }));
    return { mode, totalRmb, perCapita, breakdown, history };
  }

  function computeCheckCode(serial) {
    const s = String(serial || "EG-2026-00000");
    let sum = 0;
    for (let i = 0; i < s.length; i += 1) {
      sum = (sum * 31 + s.charCodeAt(i)) % 97;
    }
    return String(sum).padStart(2, "0");
  }

  function formatCheckedSerial(serial) {
    const clean = String(serial || "LOCAL-00000");
    if (/-[0-9]{2}$/.test(clean) && clean.split("-").length >= 4) return clean;
    return clean + "-" + computeCheckCode(clean);
  }

  function formatRmb(num, decimals) {
    const d = typeof decimals === "number" ? decimals : 2;
    return Number(num || 0).toLocaleString("en-US", {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function formatRmbFen(fen) {
    return formatRmb((Number(fen) || 0) / 100, 2);
  }

  function formatBeijingTime(iso) {
    if (!iso) return "—";
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return String(iso).slice(0, 16);
      return new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(dt);
    } catch (_) {
      return String(iso).slice(5, 16).replace("T", " ");
    }
  }

  const COPY = Object.freeze({
    pageTitleSealed: "2026 年末特别赠礼 · 每人一份，2026 圣诞特别配股",
    pageTitleClaimed: "3333.HK · 恒大负债凭证",
    brandSealed: "2026 年末特别赠礼",
    brandClaimed: "3333.HK · 公开财报对照",
    statusLive: "实时",
    statusLocal: "本地",
    carolLabel: "♪ 圣诞歌",
    nicknamePlaceholder: "圣诞幸运儿",
    nameRequiredHint: "请先填写姓名后再领取",
    claimBtn: "拆封领取",
    alreadyClaimedHint: "每人只能领取一次",
    footerSealed: "纯属开源前端演示，非真实证券或金融发行",
    footerClaimed: "纯属开源前端演示，非真实金融发行或债权凭证",
    ticker: "3333.HK",
    plateTopLeft: "03333.HK",
    plateTopCenter: "EVERGRANDE",
    plateTopRight: "1 SHARE",
    plateBottomWords: ["CERTIFICATE", "OF", "LIABILITY"],
    shareUnitLabel: "1 份恒大负债",
    issuerLine: "许家印 / 2026 圣诞特别配股",
    punchline: "圣诞快乐，今年也分你一份时代红利。",
    bgmNowPlaying: "♪ 正在播放：《朋友的酒》DJ 0.8X",
    bgmMuted: "♪ 已静音：《朋友的酒》DJ 0.8X",
    bgmMuteBtn: "静音",
    bgmUnmuteBtn: "恢复",
    scrollHint: "↓ 下滑查看负债榜与公开财报",
    lbHeading: "负债榜 · 比谁领到得多",
    lbRule: "随机发放一份负债，负得越多排名越高",
    lbOfflineNote: "当前为离线静态模式，仅展示本机领取记录；启动本地 server/app.py 后显示全量实时排行。",
    lbEmpty: "暂无领取记录",
    toastDownloaded: "高清分享图已保存",
    toastReset: "已重置本地演示状态"
  });

  global.DebtDividendData = Object.freeze({
    EVERGRANDE_TOTAL_LIABILITIES_RMB_BILLIONS,
    EVERGRANDE_BREAKDOWN_RMB_BILLIONS,
    EVERGRANDE_HISTORICAL_LIABILITIES,
    DENOMINATOR_MODES,
    TRUMP_SPACEX,
    BILIBILI_MEME,
    TIERS,
    FUN_NICKNAMES_ZH,
    COPY,
    classifyTier,
    drawLocalAmountFen,
    computePerCapita,
    computeCheckCode,
    formatCheckedSerial,
    formatRmb,
    formatRmbFen,
    formatBeijingTime
  });
})(window);
