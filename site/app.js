/**
 * debt-dividend v7 main controller
 * - Locked Pure Black (#0B0D11) + Pure Chinese (zero theme/lang toggles, zero theme/lang localStorage keys)
 * - 60fps ~1.1s Gift-Unwrap Animation (ribbon untie + wax seal pop -> gold/red spark burst -> card spring-in & amount roll)
 * - Locked Stage 2 BGM: BV1sTgo6cE9t @ t=12s (&muted=0&t=12) with silent offline file:// Web Audio fallback
 * - Leaderboard FIRST below the fold (abs(amount) descending + #1 债王 badge) + real Stage 2 rank chip
 * - Zero innerHTML anywhere
 */
(function (global) {
  "use strict";

  const D = global.DebtDividendData;
  const C = D.COPY;
  const S = global.DEBT_DIVIDEND_STORAGE;
  const Stats = global.DEBT_DIVIDEND_STATS;
  const AudioEngine = global.DebtDividendAudio;
  const CFG = global.DEBT_DIVIDEND_CONFIG || {};

  let denomMode = "0-14";
  let claimRecord = null;
  let serverOnline = false;
  let biliMounted = false;
  let isAnimating = false;
  let ambientCtrl = null;
  let toastTimer = 0;

  const els = {
    brandText: document.getElementById("brand-text"),
    statusPill: document.getElementById("status-pill"),
    btnCarol: document.getElementById("btn-carol"),
    carolLabel: document.getElementById("carol-label"),
    stageSealed: document.getElementById("stage-sealed"),
    envelopeMat: document.getElementById("envelope-mat"),
    stageClaimed: document.getElementById("stage-claimed"),
    sealedFooter: document.getElementById("sealed-footer"),
    nicknameInput: document.getElementById("nickname-input"),
    btnRandomNick: document.getElementById("btn-random-nick"),
    btnStarClaim: document.getElementById("btn-star-claim"),
    plateMat: document.getElementById("plate-mat"),
    heroPlateImg: document.getElementById("hero-plate-img"),
    certAmount: document.getElementById("cert-amount"),
    certTierPill: document.getElementById("cert-tier-pill"),
    certRankChip: document.getElementById("cert-rank-chip"),
    certSerial: document.getElementById("cert-serial"),
    btnSave45: document.getElementById("btn-save-45"),
    btnSave169: document.getElementById("btn-save-169"),
    bgmEqDot: document.getElementById("bgm-eq-dot"),
    bgmStatusText: document.getElementById("bgm-status-text"),
    btnBgmMute: document.getElementById("btn-bgm-mute"),
    biliDirectLink: document.getElementById("bili-direct-link"),
    biliMount: document.getElementById("bili-mount"),
    benchRightVal: document.getElementById("bench-right-val"),
    denomSwitcher: document.getElementById("denom-switcher"),
    historyChart: document.getElementById("history-chart"),
    denomNote: document.getElementById("denom-note"),
    ledgerTbody: document.getElementById("ledger-tbody"),
    ledgerTfoot: document.getElementById("ledger-tfoot"),
    lbMyRank: document.getElementById("lb-my-rank"),
    lbTbody: document.getElementById("lb-tbody"),
    lbNote: document.getElementById("lb-note"),
    btnReset: document.getElementById("btn-reset"),
    toast: document.getElementById("toast")
  };

  function currentStage() {
    return claimRecord ? "claimed" : "sealed";
  }

  // Optional Cloudflare Worker backend (site/config.js statsEndpoint). Empty -> same-origin local server.
  function getStatsEndpoint() {
    const raw = typeof CFG.statsEndpoint === "string" ? CFG.statsEndpoint.trim() : "";
    if (!raw || !/^https?:\/\//i.test(raw)) return "";
    return raw.replace(/\/+$/, "");
  }

  function isOnlineHttp() {
    return Boolean(window.location && (window.location.protocol === "http:" || window.location.protocol === "https:"));
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2400);
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  async function apiJson(path, opts) {
    if (!isOnlineHttp()) throw new Error("offline");
    const remote = getStatsEndpoint();
    const base = { ...(opts || {}) };
    const headers = { "Content-Type": "application/json", ...(base.headers || {}) };
    delete base.headers;
    const res = await fetch((remote || window.location.origin) + path, {
      credentials: remote ? "omit" : "same-origin",
      cache: "no-store",
      ...base,
      headers
    });
    if (!res.ok) throw new Error("http_" + res.status);
    return res.json();
  }

  function getBilibiliStartSec() {
    const raw = Number(CFG.bilibiliClimaxStartSec);
    return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
  }

  function mountBilibiliPlayer() {
    if (!els.biliMount || !isOnlineHttp()) return;
    clearNode(els.biliMount);
    const bvid = CFG.bilibiliBvid || D.BILIBILI_MEME.bvid;
    const sec = getBilibiliStartSec();
    const src =
      "https://player.bilibili.com/player.html?bvid=" +
      encodeURIComponent(bvid) +
      "&autoplay=1&muted=0&high_quality=1&danmaku=0&t=" +
      sec;
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.title = "《朋友的酒》DJ 0.8X — B 站官方播放器";
    iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
    iframe.setAttribute("allowfullscreen", "true");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    els.biliMount.appendChild(iframe);
    els.biliMount.hidden = false;
    biliMounted = true;
  }

  function unmountBilibiliPlayer() {
    if (!els.biliMount) return;
    clearNode(els.biliMount);
    els.biliMount.hidden = true;
    biliMounted = false;
  }

  function updateAudioUi() {
    const st = AudioEngine ? AudioEngine.getState() : { playing: false, mode: "carol", muted: false };
    const isClaimed = currentStage() === "claimed";

    if (els.btnCarol) {
      els.btnCarol.hidden = isClaimed;
      els.btnCarol.classList.toggle("playing", !isClaimed && st.playing);
      els.btnCarol.setAttribute("aria-pressed", String(!isClaimed && st.playing));
    }

    if (isClaimed) {
      const active = st.playing && !st.muted;
      if (els.bgmEqDot) els.bgmEqDot.classList.toggle("active", active);
      if (els.bgmStatusText) els.bgmStatusText.textContent = active ? C.bgmNowPlaying : C.bgmMuted;
      if (els.btnBgmMute) {
        els.btnBgmMute.textContent = active ? C.bgmMuteBtn : C.bgmUnmuteBtn;
        els.btnBgmMute.setAttribute("aria-pressed", String(!active));
      }
    }
  }

  function animateAmountRoll(targetFen, durationMs) {
    if (!els.certAmount) return;
    if (prefersReducedMotion() || durationMs <= 0) {
      els.certAmount.textContent = "−¥" + D.formatRmbFen(targetFen);
      return;
    }
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / durationMs);
      // Smooth ease-out cubic roll
      const eased = 1 - Math.pow(1 - t, 3);
      const curFen = Math.round(targetFen * eased);
      els.certAmount.textContent = "−¥" + D.formatRmbFen(curFen);
      if (t < 1) {
        window.requestAnimationFrame(step);
      } else {
        els.certAmount.textContent = "−¥" + D.formatRmbFen(targetFen);
        els.certAmount.classList.remove("anim-settle-pop");
        void els.certAmount.offsetWidth;
        els.certAmount.classList.add("anim-settle-pop");
      }
    }
    window.requestAnimationFrame(step);
  }

  function renderChart() {
    const canvas = els.historyChart;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const calc = D.computePerCapita(denomMode);
    const pts = calc.history;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const padL = 66;
    const padR = 34;
    const padT = 26;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxVal = Math.max(...pts.map((p) => p.perCapitaRmb)) * 1.15;
    const gridColor = "rgba(242,240,234,0.08)";
    const labelColor = "#8A8F9A";
    const lineColor = "#EE5B4D";

    ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    for (let i = 0; i <= 4; i += 1) {
      const y = padT + (plotH * i) / 4;
      const val = (maxVal * i) / 4;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      ctx.fillStyle = labelColor;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(i === 0 ? "¥0" : "−¥" + Math.round(val).toLocaleString("en-US"), padL - 10, y);
    }

    const coords = pts.map(function (pt, idx) {
      const x = padL + (plotW * idx) / Math.max(1, pts.length - 1);
      const y = padT + (pt.perCapitaRmb / maxVal) * plotH;
      return { x, y, pt };
    });

    ctx.fillStyle = "rgba(238, 91, 77, 0.20)";
    for (let gx = padL; gx <= W - padR; gx += 8) {
      let curveY = padT;
      for (let i = 0; i < coords.length - 1; i += 1) {
        if (gx >= coords[i].x && gx <= coords[i + 1].x) {
          const t = (gx - coords[i].x) / Math.max(1, coords[i + 1].x - coords[i].x);
          curveY = coords[i].y + t * (coords[i + 1].y - coords[i].y);
          break;
        }
      }
      for (let gy = padT + 4; gy < curveY - 3; gy += 8) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    coords.forEach(function (c, i) {
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.stroke();

    coords.forEach(function (c, idx) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, idx === coords.length - 1 ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = lineColor;
      ctx.fill();

      ctx.fillStyle = labelColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(c.pt.label, c.x, H - padB + 10);

      if (idx === 0 || idx === 3 || idx === coords.length - 1) {
        ctx.fillStyle = "#F2F0EA";
        ctx.textBaseline = "bottom";
        if (idx === 0) {
          // Left-aligned with +10px breathing room away from Y-axis tick −¥6,973
          ctx.textAlign = "left";
          ctx.fillText("−¥" + Math.round(c.pt.perCapitaRmb).toLocaleString("en-US"), c.x + 10, c.y - 8);
        } else if (idx === coords.length - 1) {
          ctx.textAlign = "right";
          ctx.fillText("−¥" + Math.round(c.pt.perCapitaRmb).toLocaleString("en-US"), c.x, c.y - 8);
        } else {
          ctx.textAlign = "center";
          ctx.fillText("−¥" + Math.round(c.pt.perCapitaRmb).toLocaleString("en-US"), c.x, c.y - 8);
        }
      }
    });
  }

  function renderFilings() {
    const calc = D.computePerCapita(denomMode);
    els.benchRightVal.textContent = "−¥" + D.formatRmb(calc.perCapita, 2);
    els.denomNote.textContent = calc.mode.zhNote;

    const pills = els.denomSwitcher.querySelectorAll(".denom-pill");
    pills.forEach(function (btn) {
      const m = btn.getAttribute("data-mode");
      btn.classList.toggle("active", m === denomMode);
    });

    renderChart();

    clearNode(els.ledgerTbody);
    calc.breakdown.forEach(function (row) {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      const sw = document.createElement("span");
      sw.className = "ledger-swatch";
      sw.style.backgroundColor = row.color;
      tdName.appendChild(sw);
      tdName.appendChild(document.createTextNode(row.zh));

      const tdAmt = document.createElement("td");
      tdAmt.className = "num";
      tdAmt.textContent = D.formatRmb(row.amountBillions, 2);

      const tdPct = document.createElement("td");
      tdPct.className = "num";
      tdPct.textContent = row.sharePct.toFixed(2) + "%";

      const tdPer = document.createElement("td");
      tdPer.className = "num";
      tdPer.textContent = "−¥" + D.formatRmb(row.perCapitaRmb, 2);

      tr.append(tdName, tdAmt, tdPct, tdPer);
      els.ledgerTbody.appendChild(tr);
    });

    clearNode(els.ledgerTfoot);
    const footTr = document.createElement("tr");
    const f1 = document.createElement("td"); f1.textContent = "负债合计";
    const f2 = document.createElement("td"); f2.className = "num"; f2.textContent = D.formatRmb(D.EVERGRANDE_TOTAL_LIABILITIES_RMB_BILLIONS, 2);
    const f3 = document.createElement("td"); f3.className = "num"; f3.textContent = "100.00%";
    const f4 = document.createElement("td"); f4.className = "num"; f4.textContent = "−¥" + D.formatRmb(calc.perCapita, 2);
    footTr.append(f1, f2, f3, f4);
    els.ledgerTfoot.appendChild(footTr);
  }

  function updateRankBadges(myRank, totalClaims) {
    if (myRank && totalClaims > 0) {
      const txt = "当前第 " + myRank + " 名 · 共 " + totalClaims + " 人";
      els.certRankChip.textContent = txt;
      els.certRankChip.hidden = false;
      els.lbMyRank.textContent = txt;
    } else {
      els.certRankChip.hidden = true;
      els.lbMyRank.textContent = "";
    }
  }

  function appendLeaderboardRow(rank, nick, serial, amountFen, claimedAt, isMe) {
    const tr = document.createElement("tr");
    if (isMe) tr.className = "is-me";

    const c1 = document.createElement("td");
    c1.textContent = String(rank);

    const c2 = document.createElement("td");
    c2.appendChild(document.createTextNode(nick || C.nicknamePlaceholder));
    if (rank === 1) {
      const crown = document.createElement("span");
      crown.className = "crown-badge";
      crown.textContent = "债王";
      c2.appendChild(crown);
    }

    const c3 = document.createElement("td");
    c3.textContent = D.formatCheckedSerial(serial);

    const c4 = document.createElement("td");
    c4.className = "num amt-col";
    c4.textContent = "−¥" + D.formatRmbFen(amountFen);

    const c5 = document.createElement("td");
    c5.className = "num";
    c5.textContent = D.formatBeijingTime(claimedAt);

    tr.append(c1, c2, c3, c4, c5);
    els.lbTbody.appendChild(tr);
  }

  async function refreshLeaderboard() {
    clearNode(els.lbTbody);

    if (serverOnline) {
      try {
        const clientToken = S && typeof S.getOrCreateAnonId === "function" ? S.getOrCreateAnonId() : "";
        const res = await apiJson("/api/leaderboard?limit=20", {
          headers: clientToken ? { "Content-Type": "application/json", "X-Client-Token": clientToken } : { "Content-Type": "application/json" }
        });
        // Local server returns "entries"; the Cloudflare Worker returns "rows" (alias "leaderboard").
        const rows = Array.isArray(res.entries)
          ? res.entries.slice()
          : Array.isArray(res.rows)
            ? res.rows.slice()
            : Array.isArray(res.leaderboard)
              ? res.leaderboard.slice()
              : [];
        // Sort strictly by abs(amountFen) descending (most negative = #1)
        rows.sort(function (a, b) {
          return Math.abs(Number(b.amountFen || 0)) - Math.abs(Number(a.amountFen || 0));
        });
        const total = Number(res.totalClaims || rows.length);
        let myRank = res.myRank || null;
        if (!myRank && claimRecord) {
          const idx = rows.findIndex(function (r) { return r.serial === claimRecord.serial; });
          if (idx !== -1) myRank = idx + 1;
        }
        updateRankBadges(myRank, total);
        els.lbNote.textContent = "";

        if (!rows.length) {
          const tr = document.createElement("tr");
          const td = document.createElement("td");
          td.colSpan = 5;
          td.textContent = C.lbEmpty;
          tr.appendChild(td);
          els.lbTbody.appendChild(tr);
          return;
        }

        rows.forEach(function (r, idx) {
          const isMe = Boolean(r.isMe) || Boolean(claimRecord && r.serial === claimRecord.serial);
          appendLeaderboardRow(idx + 1, r.nickname, r.serial, r.amountFen, r.claimedAt, isMe);
        });
        return;
      } catch (_) {}
    }

    // Offline static mode: show only this browser's real claim
    els.lbNote.textContent = C.lbOfflineNote;
    if (claimRecord) {
      updateRankBadges(1, 1);
      appendLeaderboardRow(1, claimRecord.nickname, claimRecord.serial, claimRecord.amountFen, claimRecord.claimedAt, true);
    } else {
      updateRankBadges(null, 0);
    }
  }

  function renderAll(options) {
    const opts = options || {};
    const isClaimed = Boolean(claimRecord);

    document.title = isClaimed ? C.pageTitleClaimed : C.pageTitleSealed;
    els.brandText.textContent = isClaimed ? C.brandClaimed : C.brandSealed;
    els.statusPill.textContent = serverOnline ? C.statusLive : C.statusLocal;
    els.statusPill.classList.toggle("live", serverOnline);

    els.stageSealed.hidden = isClaimed;
    els.stageClaimed.hidden = !isClaimed;
    if (els.sealedFooter) els.sealedFooter.hidden = isClaimed;

    if (claimRecord) {
      const nick = (claimRecord.nickname || "").trim() || C.nicknamePlaceholder;
      const checkedSerial = D.formatCheckedSerial(claimRecord.serial);
      const tier = D.classifyTier(claimRecord.amountFen);
      els.certTierPill.textContent = tier.zh;
      els.certTierPill.className = "tier-pill tone-" + tier.tone;
      els.certSerial.textContent = nick + " · " + checkedSerial;

      if (opts.animateReveal && !prefersReducedMotion()) {
        els.plateMat.classList.remove("anim-spring-in");
        void els.plateMat.offsetWidth;
        els.plateMat.classList.add("anim-spring-in");
        animateAmountRoll(claimRecord.amountFen, 620);
      } else {
        els.certAmount.textContent = "−¥" + D.formatRmbFen(claimRecord.amountFen);
      }
    }

    const bvid = CFG.bilibiliBvid || D.BILIBILI_MEME.bvid;
    const sec = getBilibiliStartSec();
    els.biliDirectLink.href = "https://www.bilibili.com/video/" + encodeURIComponent(bvid) + "/?t=" + sec;

    if (ambientCtrl) ambientCtrl.setStage(currentStage());
    updateAudioUi();

    if (isClaimed) {
      renderFilings();
      refreshLeaderboard();
    }
  }


  // ---------------------------------------------------------------------------
  // Optional GitHub login + Star verification (only active when /api/stats says authEnabled: true).
  // Session token arrives as URL fragment "#gh_session=..." and is kept in localStorage.
  // ---------------------------------------------------------------------------
  const GH_SESSION_KEY = "debt_dividend_gh_session_v1";
  const ghAuth = { enabled: false, session: "", me: null };

  function readGhSession() {
    try { return localStorage.getItem(GH_SESSION_KEY) || ""; } catch (_) { return ""; }
  }

  function writeGhSession(token) {
    try {
      if (token) localStorage.setItem(GH_SESSION_KEY, token);
      else localStorage.removeItem(GH_SESSION_KEY);
    } catch (_) {}
  }

  function consumeGhFragment() {
    let hash = "";
    try { hash = window.location.hash || ""; } catch (_) { return ""; }
    if (!hash || (hash.indexOf("gh_session=") === -1 && hash.indexOf("gh_error=") === -1)) return "";
    const params = new URLSearchParams(hash.slice(1));
    const token = params.get("gh_session") || "";
    const err = params.get("gh_error") || "";
    try {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch (_) {}
    if (token && /^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      writeGhSession(token);
      return "";
    }
    return err || "";
  }

  function startGithubLogin() {
    const base = getStatsEndpoint() || window.location.origin;
    const returnTo = window.location.origin + window.location.pathname;
    window.location.href = base + "/api/auth/github/start?return_to=" + encodeURIComponent(returnTo);
  }

  function ensureGhRow() {
    let row = document.getElementById("gh-auth-row");
    if (row) return row;
    const form = document.querySelector(".claim-form");
    if (!form) return null;
    row = document.createElement("div");
    row.id = "gh-auth-row";
    row.className = "gh-auth-row";
    const status = document.createElement("span");
    status.id = "gh-auth-status";
    status.className = "gh-auth-status";
    const btn = document.createElement("button");
    btn.id = "btn-gh-auth";
    btn.className = "gh-auth-btn";
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (ghAuth.session) {
        apiJson("/api/auth/logout", {
          method: "POST",
          headers: { Authorization: "Bearer " + ghAuth.session }
        }).catch(function () {});
        writeGhSession("");
        ghAuth.session = "";
        ghAuth.me = null;
        renderGhRow();
      } else {
        startGithubLogin();
      }
    });
    row.appendChild(status);
    row.appendChild(btn);
    form.appendChild(row);
    return row;
  }

  function renderGhRow() {
    if (!ghAuth.enabled) {
      const old = document.getElementById("gh-auth-row");
      if (old) old.remove();
      return;
    }
    const row = ensureGhRow();
    if (!row) return;
    const status = document.getElementById("gh-auth-status");
    const btn = document.getElementById("btn-gh-auth");
    if (!ghAuth.session || !ghAuth.me) {
      status.textContent = "领取前先用 GitHub 登录确认 Star";
      btn.textContent = "GitHub 登录";
    } else if (ghAuth.me.alreadyClaimed) {
      status.textContent = "@" + ghAuth.me.login + " 已领取过";
      btn.textContent = "退出";
    } else if (ghAuth.me.starred) {
      status.textContent = "@" + ghAuth.me.login + " · Star 已确认";
      btn.textContent = "退出";
    } else {
      status.textContent = "@" + ghAuth.me.login + " · 还没检测到 Star";
      btn.textContent = "退出";
    }
    if (els.btnStarClaim && !claimRecord) {
      els.btnStarClaim.textContent = ghAuth.session ? "★ 拆封领取" : "★ 用 GitHub 登录并拆封";
    }
  }

  async function initGithubAuth() {
    const fragError = consumeGhFragment();
    if (!getStatsEndpoint() && !isOnlineHttp()) return;
    let stats = null;
    try {
      stats = await apiJson("/api/stats", { method: "GET" });
    } catch (_) {
      return;
    }
    if (!stats || stats.authEnabled !== true) return;
    ghAuth.enabled = true;
    ghAuth.session = readGhSession();
    if (ghAuth.session) {
      try {
        const me = await apiJson("/api/auth/me", {
          method: "GET",
          headers: { Authorization: "Bearer " + ghAuth.session }
        });
        if (me && me.authenticated) {
          ghAuth.me = me;
          serverOnline = true;
          if (me.claim) {
            claimRecord = me.claim;
            if (S) S.saveClaim(claimRecord);
          }
        }
      } catch (_) {
        writeGhSession("");
        ghAuth.session = "";
        ghAuth.me = null;
      }
    }
    renderGhRow();
    if (fragError) {
      showToast(fragError === "access_denied" ? "已取消 GitHub 登录" : "GitHub 登录没完成，请再试一次");
    }
  }

  async function resolveGithubClaimData(nickname) {
    try {
      const res = await apiJson("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ghAuth.session },
        body: JSON.stringify({ nickname, mode: denomMode, perkId: "skyline-view", claimVia: "star" })
      });
      if (res && res.claim) {
        if (S) S.saveClaim(res.claim);
        return res.claim;
      }
    } catch (_) {}
    // Never fabricate a local serial in verified mode; fall back to the account's existing claim if any.
    if (ghAuth.me && ghAuth.me.claim) return ghAuth.me.claim;
    showToast("领取没成功，请刷新后再试");
    return null;
  }

  let claimingInFlight = false;

  async function resolveClaimData(nickname) {
    if (serverOnline && ghAuth.enabled) {
      return resolveGithubClaimData(nickname);
    }
    if (serverOnline) {
      apiJson("/api/event", {
        method: "POST",
        body: JSON.stringify({ event: "star_click" })
      }).catch(function () {});
      try {
        const clientToken = S && typeof S.getOrCreateAnonId === "function" ? S.getOrCreateAnonId() : ("tok-" + Date.now());
        const res = await apiJson("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Client-Token": clientToken },
          body: JSON.stringify({ clientToken, nickname, mode: denomMode, perkId: "skyline-view", claimVia: "star" })
        });
        if (res && res.claim) {
          if (S) S.saveClaim(res.claim);
          return res.claim;
        }
      } catch (_) {}
    }

    const localNum = String(Math.floor(10000 + Math.random() * 89999));
    if (Stats && typeof Stats.trackEvent === "function") {
      Stats.trackEvent("claim_click", { channel: "star" });
    }
    const localRec = {
      serial: "LOCAL-" + localNum,
      nickname,
      amountFen: D.drawLocalAmountFen(),
      modeId: denomMode,
      perkId: "skyline-view",
      claimVia: "star",
      claimedAt: new Date().toISOString()
    };
    if (S) S.saveClaim(localRec);
    return localRec;
  }

  async function handleClaim() {
    if (claimingInFlight || isAnimating || claimRecord) return;
    if (ghAuth.enabled && !ghAuth.session) {
      startGithubLogin();
      return;
    }
    if (ghAuth.enabled && ghAuth.me && ghAuth.me.starred === false && !ghAuth.me.alreadyClaimed) {
      if (CFG.repoUrl) {
        try { window.open(CFG.repoUrl, "_blank", "noopener,noreferrer"); } catch (_) {}
      }
      showToast("还没检测到这个 GitHub 账号的 Star，点完再回来领取");
      return;
    }
    claimingInFlight = true;
    isAnimating = true;
    if (els.btnStarClaim) els.btnStarClaim.disabled = true;

    const nickname = (els.nicknameInput.value || "").trim() || C.nicknamePlaceholder;
    const useBili = isOnlineHttp();

    // Start idempotent claim network call immediately in parallel with the unwrap animation
    const claimPromise = resolveClaimData(nickname);

    // Kick off audio vinyl brake -> Stage 2 BGM handoff immediately on user gesture
    if (AudioEngine) {
      AudioEngine.transitionToStage2(useBili, function (shouldPlay) {
        if (useBili && shouldPlay) mountBilibiliPlayer();
      });
    } else if (useBili) {
      mountBilibiliPlayer();
    }

    if (CFG.repoUrl) {
      try { window.open(CFG.repoUrl, "_blank", "noopener,noreferrer"); } catch (_) {}
    }

    if (!prefersReducedMotion()) {
      // Phase 1 (0.00s - 0.34s): Ribbon unties outward + gold wax seal pops & shimmers
      els.envelopeMat.classList.add("anim-ribbon");

      await new Promise(function (r) { setTimeout(r, 320); });

      // Phase 2 (0.32s - 0.62s): Envelope lifts & fades + gold/crimson spark burst on snow canvas
      const rect = els.envelopeMat.getBoundingClientRect();
      if (ambientCtrl && typeof ambientCtrl.triggerBurst === "function") {
        ambientCtrl.triggerBurst(rect.left + rect.width / 2, rect.top + rect.height / 2);
      }
      els.envelopeMat.classList.add("anim-burst");
      els.stageSealed.classList.add("anim-fadeout");

      await new Promise(function (r) { setTimeout(r, 300); });
    }

    claimRecord = await claimPromise;
    if (!claimRecord) {
      els.envelopeMat.classList.remove("anim-ribbon", "anim-burst");
      els.stageSealed.classList.remove("anim-fadeout");
      if (els.btnStarClaim) els.btnStarClaim.disabled = false;
      isAnimating = false;
      claimingInFlight = false;
      renderAll();
      return;
    }
    if (S) S.saveClaim(claimRecord);

    // Clean Stage 1 animation classes
    els.envelopeMat.classList.remove("anim-ribbon", "anim-burst");
    els.stageSealed.classList.remove("anim-fadeout");

    // Phase 3 (0.62s - 1.24s): Stage 2 springs upright + amount rolls smoothly from −¥0.00
    renderAll({ animateReveal: true });
    window.scrollTo({ top: 0, behavior: "instant" });
    isAnimating = false;
    claimingInFlight = false;
  }

  async function downloadCard(aspect) {
    if (!claimRecord || !global.DebtDividendCardRenderer) return;
    const canvas = await global.DebtDividendCardRenderer.renderShareCard({
      aspect,
      nickname: claimRecord.nickname,
      amountFen: claimRecord.amountFen,
      serial: claimRecord.serial,
      heroImg: els.heroPlateImg
    });
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = "debt-dividend-" + aspect + ".png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (serverOnline) {
      apiJson("/api/event", { method: "POST", body: JSON.stringify({ event: "share_download" }) }).catch(function () {});
    }
    showToast(C.toastDownloaded);
  }

  async function init() {
    ambientCtrl = global.DebtDividendAmbient
      ? global.DebtDividendAmbient.createAmbientFx(document.getElementById("snow-canvas"))
      : null;

    if (AudioEngine) {
      AudioEngine.onChange(updateAudioUi);
      AudioEngine.bindAutoUnlock(currentStage);
    }

    // Synchronously read local claim BEFORE first paint -> zero unclaimed flash on reload
    if (S) {
      const saved = S.loadClaim();
      if (saved && saved.serial) {
        claimRecord = saved;
        renderAll();
      }
    }

    if (isOnlineHttp()) {
      await initGithubAuth();
    }

    if (isOnlineHttp() && !(ghAuth.enabled && ghAuth.session)) {
      try {
        const clientToken = S && typeof S.getOrCreateAnonId === "function" ? S.getOrCreateAnonId() : "";
        const res = await apiJson("/api/me", {
          headers: clientToken ? { "Content-Type": "application/json", "X-Client-Token": clientToken } : { "Content-Type": "application/json" }
        });
        serverOnline = true;
        if (res && res.claim) {
          claimRecord = res.claim;
          if (S) S.saveClaim(claimRecord);
        }
        apiJson("/api/event", { method: "POST", body: JSON.stringify({ event: "page_view" }) }).catch(function () {});
      } catch (_) {
        serverOnline = false;
      }
    }

    if (claimRecord && isOnlineHttp() && (!AudioEngine || !AudioEngine.getState().muted)) {
      mountBilibiliPlayer();
    }

    els.btnCarol.addEventListener("click", function () {
      if (AudioEngine) AudioEngine.toggleCarol();
    });

    els.btnBgmMute.addEventListener("click", function () {
      const useBili = isOnlineHttp();
      const nowPlaying = AudioEngine ? AudioEngine.toggleStage2Mute(useBili) : !biliMounted;
      if (useBili) {
        if (nowPlaying) mountBilibiliPlayer();
        else unmountBilibiliPlayer();
      }
      updateAudioUi();
    });

    els.btnRandomNick.addEventListener("click", function () {
      const pool = D.FUN_NICKNAMES_ZH;
      els.nicknameInput.value = pool[Math.floor(Math.random() * pool.length)];
    });

    els.btnStarClaim.addEventListener("click", function () { handleClaim(); });
    els.btnSave45.addEventListener("click", function () { downloadCard("4x5"); });
    els.btnSave169.addEventListener("click", function () { downloadCard("16x9"); });

    els.denomSwitcher.addEventListener("click", function (ev) {
      const btn = ev.target.closest(".denom-pill");
      if (!btn) return;
      denomMode = btn.getAttribute("data-mode") || "0-14";
      renderFilings();
    });

    const isDemoParam = (function () {
      try { return new URLSearchParams(window.location.search).get("demo") === "1"; } catch (_) { return false; }
    })();
    if (els.btnReset) {
      els.btnReset.hidden = !isDemoParam;
      els.btnReset.addEventListener("click", function () {
        if (!isDemoParam) return;
        if (serverOnline) {
          showToast("已锁定每人仅限领取一次");
          return;
        }
        if (S) S.clearClaim();
        claimRecord = null;
        claimingInFlight = false;
        if (els.btnStarClaim) els.btnStarClaim.disabled = false;
        unmountBilibiliPlayer();
        if (AudioEngine) AudioEngine.stop(false);
        renderAll();
        showToast(C.toastReset);
      });
    }

    renderAll();
  }

  init();
})(window);
