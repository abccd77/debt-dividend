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
    nameHint: document.getElementById("name-hint"),
    btnRandomNick: document.getElementById("btn-random-nick"),
    btnClaim: document.getElementById("btn-claim"),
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
    lbTotalPeople: document.getElementById("lb-total-people"),
    lbTotalAmount: document.getElementById("lb-total-amount"),
    lbMarquee: document.getElementById("lb-marquee"),
    lbTrack: document.getElementById("lb-track"),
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
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok) {
      const err = new Error((data && (data.error || data.message)) || ("http_" + res.status));
      err.status = res.status;
      err.payload = data;
      throw err;
    }
    return data;
  }

  function readEnteredName() {
    const raw = els.nicknameInput ? els.nicknameInput.value : "";
    if (S && typeof S.sanitizeNickname === "function") return S.sanitizeNickname(raw);
    return String(raw || "").trim();
  }

  function syncNameGate() {
    const name = readEnteredName();
    const ok = Boolean(name);
    if (els.btnClaim && !claimRecord) els.btnClaim.disabled = !ok;
    if (els.nicknameInput) els.nicknameInput.classList.toggle("is-invalid", !ok && Boolean((els.nicknameInput.value || "").length));
    if (els.nameHint) {
      els.nameHint.textContent = ok ? "姓名已填写，可以拆封领取" : C.nameRequiredHint;
      els.nameHint.classList.toggle("is-ok", ok);
    }
    return ok;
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

  function updateCumulativeStats(totalClaims, totalAmountFen) {
    const people = Math.max(0, Number(totalClaims) || 0);
    const fen = Math.max(0, Number(totalAmountFen) || 0);
    if (els.lbTotalPeople) els.lbTotalPeople.textContent = people + " 人";
    if (els.lbTotalAmount) els.lbTotalAmount.textContent = "−¥" + D.formatRmbFen(fen);
  }

  function makeLeaderboardRow(rank, nick, serial, amountFen, isMe) {
    const row = document.createElement("div");
    row.className = "lb-row" + (isMe ? " is-me" : "");
    row.setAttribute("role", "listitem");

    const c1 = document.createElement("span");
    c1.className = "lb-row-rank";
    c1.textContent = String(rank);

    const c2 = document.createElement("span");
    c2.className = "lb-row-name";
    c2.appendChild(document.createTextNode(nick || C.nicknamePlaceholder));
    if (rank === 1) {
      const crown = document.createElement("span");
      crown.className = "crown-badge";
      crown.textContent = "债王";
      c2.appendChild(crown);
    }

    const c3 = document.createElement("span");
    c3.className = "lb-row-serial";
    c3.textContent = D.formatCheckedSerial(serial);

    const c4 = document.createElement("span");
    c4.className = "lb-row-amt";
    c4.textContent = "−¥" + D.formatRmbFen(amountFen);

    row.append(c1, c2, c3, c4);
    return row;
  }

  function renderLeaderboardRows(rows) {
    if (!els.lbTrack) return;
    clearNode(els.lbTrack);
    els.lbTrack.classList.remove("is-flowing");
    els.lbTrack.style.removeProperty("--lb-duration");
    els.lbTrack.style.transform = "";

    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "lb-empty";
      empty.textContent = C.lbEmpty;
      els.lbTrack.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    rows.forEach(function (r, idx) {
      const isMe = Boolean(r.isMe) || Boolean(claimRecord && r.serial === claimRecord.serial);
      fragment.appendChild(makeLeaderboardRow(idx + 1, r.nickname, r.serial, r.amountFen, isMe));
    });
    els.lbTrack.appendChild(fragment);

    const reduceMotion = prefersReducedMotion();
    const viewportH = els.lbMarquee ? els.lbMarquee.clientHeight : 280;
    const contentH = els.lbTrack.scrollHeight;
    const shouldFlow = !reduceMotion && rows.length >= 2 && contentH > Math.max(120, viewportH * 0.55);
    if (!shouldFlow) return;

    const clone = els.lbTrack.cloneNode(true);
    while (clone.firstChild) {
      const clonedRow = clone.firstChild;
      if (clonedRow.setAttribute) clonedRow.setAttribute("aria-hidden", "true");
      els.lbTrack.appendChild(clonedRow);
    }
    const durationSec = Math.max(16, rows.length * 2.4);
    els.lbTrack.style.setProperty("--lb-duration", durationSec + "s");
    els.lbTrack.classList.add("is-flowing");
  }

  function bindLeaderboardPause() {
    if (!els.lbMarquee) return;
    const pause = function () { els.lbMarquee.classList.add("is-paused"); };
    const resume = function () { els.lbMarquee.classList.remove("is-paused"); };
    els.lbMarquee.addEventListener("mouseenter", pause);
    els.lbMarquee.addEventListener("mouseleave", resume);
    els.lbMarquee.addEventListener("focusin", pause);
    els.lbMarquee.addEventListener("focusout", resume);
    els.lbMarquee.addEventListener("touchstart", pause, { passive: true });
    els.lbMarquee.addEventListener("touchend", resume, { passive: true });
    els.lbMarquee.addEventListener("touchcancel", resume, { passive: true });
  }

  async function refreshLeaderboard() {
    if (serverOnline) {
      try {
        const clientToken = S && typeof S.getOrCreateAnonId === "function" ? S.getOrCreateAnonId() : "";
        const res = await apiJson("/api/leaderboard?limit=50", {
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
        rows.sort(function (a, b) {
          return Math.abs(Number(b.amountFen || 0)) - Math.abs(Number(a.amountFen || 0));
        });
        const total = Number(res.totalClaims || rows.length);
        const totalAmount = Number(
          res.totalAmountFen ||
          rows.reduce(function (sum, r) { return sum + Math.abs(Number(r.amountFen || 0)); }, 0)
        );
        let myRank = res.myRank || null;
        if (!myRank && claimRecord) {
          const idx = rows.findIndex(function (r) { return r.serial === claimRecord.serial; });
          if (idx !== -1) myRank = idx + 1;
        }
        updateRankBadges(myRank, total);
        updateCumulativeStats(total, totalAmount);
        els.lbNote.textContent = "";
        renderLeaderboardRows(rows);
        return;
      } catch (_) {}
    }

    els.lbNote.textContent = C.lbOfflineNote;
    if (claimRecord) {
      updateRankBadges(1, 1);
      updateCumulativeStats(1, claimRecord.amountFen);
      renderLeaderboardRows([{
        nickname: claimRecord.nickname,
        serial: claimRecord.serial,
        amountFen: claimRecord.amountFen,
        claimedAt: claimRecord.claimedAt,
        isMe: true
      }]);
    } else {
      updateRankBadges(null, 0);
      updateCumulativeStats(0, 0);
      renderLeaderboardRows([]);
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


  let claimingInFlight = false;

  async function resolveClaimData(nickname) {
    if (serverOnline) {
      try {
        const clientToken = S && typeof S.getOrCreateAnonId === "function" ? S.getOrCreateAnonId() : ("tok-" + Date.now());
        const res = await apiJson("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Client-Token": clientToken },
          body: JSON.stringify({ clientToken, nickname, mode: denomMode, perkId: "skyline-view", claimVia: "direct" })
        });
        if (res && res.claim) {
          if (S) S.saveClaim(res.claim);
          if (res.alreadyClaimed) showToast(C.alreadyClaimedHint);
          return res.claim;
        }
      } catch (err) {
        const msg = (err && err.payload && (err.payload.error || err.payload.message)) || (err && err.message) || "领取没成功，请刷新后再试";
        showToast(msg);
        return null;
      }
    }

    const localNum = String(Math.floor(10000 + Math.random() * 89999));
    if (Stats && typeof Stats.trackEvent === "function") {
      Stats.trackEvent("claim_click");
    }
    const localRec = {
      serial: "LOCAL-" + localNum,
      nickname,
      amountFen: D.drawLocalAmountFen(),
      modeId: denomMode,
      perkId: "skyline-view",
      claimVia: "direct",
      claimedAt: new Date().toISOString()
    };
    if (S) S.saveClaim(localRec);
    return localRec;
  }

  async function handleClaim() {
    if (claimingInFlight || isAnimating || claimRecord) {
      if (claimRecord) showToast(C.alreadyClaimedHint);
      return;
    }
    const nickname = readEnteredName();
    if (!nickname) {
      syncNameGate();
      showToast(C.nameRequiredHint);
      if (els.nicknameInput) els.nicknameInput.focus();
      return;
    }
    claimingInFlight = true;
    isAnimating = true;
    if (els.btnClaim) els.btnClaim.disabled = true;

    const useBili = isOnlineHttp();
    const claimPromise = resolveClaimData(nickname);

    if (AudioEngine) {
      AudioEngine.transitionToStage2(useBili, function (shouldPlay) {
        if (useBili && shouldPlay) mountBilibiliPlayer();
      });
    } else if (useBili) {
      mountBilibiliPlayer();
    }

    if (!prefersReducedMotion()) {
      els.envelopeMat.classList.add("anim-ribbon");
      await new Promise(function (r) { setTimeout(r, 320); });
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
      isAnimating = false;
      claimingInFlight = false;
      syncNameGate();
      renderAll();
      return;
    }
    if (S) S.saveClaim(claimRecord);

    els.envelopeMat.classList.remove("anim-ribbon", "anim-burst");
    els.stageSealed.classList.remove("anim-fadeout");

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

    if (S && typeof S.getOrCreateAnonId === "function") S.getOrCreateAnonId();

    if (isOnlineHttp()) {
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
      syncNameGate();
    });

    els.nicknameInput.addEventListener("input", syncNameGate);
    els.nicknameInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        handleClaim();
      }
    });
    els.btnClaim.addEventListener("click", function () { handleClaim(); });
    bindLeaderboardPause();
    syncNameGate();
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
        syncNameGate();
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
