/**
 * Client-side Canvas 2D HD Share Card Exporter v7 (4:5 1200x1500 & 16:9 1200x675).
 * Locked Pure Black (#0B0D11) + Pure Chinese.
 * Museum-matted boss-xu photo with dark top/bottom caption bars (0% overlap on hair or gold H buckle),
 * oversized 3333.HK, MASSIVE vivid red amount, bold 1 份恒大负债 + tier pill, recipient/serial, and punchline.
 */
(function (global) {
  "use strict";

  const SERIF_DISPLAY = '"Instrument Serif", "Cormorant Garamond", Georgia, serif';
  const SANS_STACK = '"Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif';
  const MONO_STACK = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const NO_LINE_START = new Set(["！", "。", "，", "、", "？", "；", "：", "）", "》", "」", "』"]);

  function wrapLines(ctx, text, maxWidth) {
    const chars = Array.from(String(text || ""));
    const lines = [];
    let line = "";
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        if (NO_LINE_START.has(ch)) {
          line += ch;
          continue;
        }
        lines.push(line);
        line = ch === " " ? "" : ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawTrackedText(ctx, text, cx, y, tracking) {
    const chars = Array.from(text);
    const widths = chars.map((c) => ctx.measureText(c).width);
    const total = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
    let cur = cx - total / 2;
    ctx.save();
    ctx.textAlign = "left";
    for (let i = 0; i < chars.length; i += 1) {
      ctx.fillText(chars[i], cur, y);
      cur += widths[i] + tracking;
    }
    ctx.restore();
  }

  function drawWordSpacedCaption(ctx, words, cx, y, letterTracking, wordGap) {
    const wordWidths = words.map(function (w) {
      const chars = Array.from(w);
      let sum = 0;
      for (let i = 0; i < chars.length; i += 1) {
        sum += ctx.measureText(chars[i]).width;
        if (i < chars.length - 1) sum += letterTracking;
      }
      return sum;
    });
    const total = wordWidths.reduce((a, b) => a + b, 0) + wordGap * Math.max(0, words.length - 1);
    let cur = cx - total / 2;
    ctx.save();
    ctx.textAlign = "left";
    for (let wIdx = 0; wIdx < words.length; wIdx += 1) {
      const chars = Array.from(words[wIdx]);
      for (let cIdx = 0; cIdx < chars.length; cIdx += 1) {
        ctx.fillText(chars[cIdx], cur, y);
        cur += ctx.measureText(chars[cIdx]).width + (cIdx < chars.length - 1 ? letterTracking : 0);
      }
      cur += wordGap;
    }
    ctx.restore();
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawMuseumPlate(ctx, img, x, y, w, photoH, copy) {
    const mat = Math.round(w * 0.022);
    const barH = Math.round(w * 0.082);
    const totalH = mat * 2 + barH * 2 + photoH;

    ctx.save();
    ctx.shadowColor = "rgba(235, 242, 255, 0.22)";
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "#F7F5F0";
    ctx.fillRect(x, y, w, totalH);
    ctx.restore();

    const ix = x + mat;
    const iw = w - mat * 2;
    const topBarY = y + mat;
    const imgY = topBarY + barH;
    const botBarY = imgY + photoH;

    ctx.fillStyle = "#111419";
    ctx.fillRect(ix, topBarY, iw, barH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, imgY, iw, photoH);
    ctx.clip();
    if (img && img.complete && img.naturalWidth > 0) {
      const imgRatio = img.naturalWidth / img.naturalHeight;
      const boxRatio = iw / photoH;
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (imgRatio > boxRatio) {
        sw = img.naturalHeight * boxRatio;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = img.naturalWidth / boxRatio;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, ix, imgY, iw, photoH);
    } else {
      ctx.fillStyle = "#141820";
      ctx.fillRect(ix, imgY, iw, photoH);
    }
    ctx.restore();

    ctx.fillStyle = "#111419";
    ctx.fillRect(ix, botBarY, iw, barH);

    const padX = Math.round(iw * 0.048);
    const topMidY = topBarY + barH / 2 + 1;
    ctx.fillStyle = "rgba(248, 246, 240, 0.96)";
    ctx.textBaseline = "middle";

    ctx.font = "600 " + Math.round(iw * 0.032) + "px " + SANS_STACK;
    ctx.textAlign = "left";
    ctx.fillText(copy.plateTopLeft, ix + padX, topMidY);

    ctx.textAlign = "right";
    ctx.fillText(copy.plateTopRight, ix + iw - padX, topMidY);

    ctx.font = "600 " + Math.round(iw * 0.043) + "px " + SANS_STACK;
    drawTrackedText(ctx, copy.plateTopCenter, ix + iw / 2, topMidY, Math.round(iw * 0.011));

    const botMidY = botBarY + barH / 2 + 1;
    ctx.fillStyle = "rgba(248, 246, 240, 0.95)";
    ctx.font = "600 " + Math.round(iw * 0.029) + "px " + SANS_STACK;
    drawWordSpacedCaption(
      ctx,
      copy.plateBottomWords,
      ix + iw / 2,
      botMidY,
      Math.round(iw * 0.0085),
      Math.round(iw * 0.044)
    );

    return totalH;
  }

  function drawTierPill(ctx, text, x, y, tone, sizeCfg) {
    ctx.save();
    const fontSize = (sizeCfg && sizeCfg.fontSize) || 32;
    const ph = (sizeCfg && sizeCfg.height) || 58;
    const padX = (sizeCfg && sizeCfg.padX) || 32;
    const centered = !!(sizeCfg && sizeCfg.centered);

    ctx.font = "800 " + fontSize + "px " + SANS_STACK;
    const tw = ctx.measureText(text).width;
    const pw = tw + padX * 2;
    const px = centered ? x - pw / 2 : x;
    const py = y - ph / 2;

    let bg = "rgba(45, 118, 86, 0.30)";
    let border = "rgba(108, 208, 160, 0.62)";
    let fg = "#9CF0C3";
    let glow = "rgba(45, 118, 86, 0.28)";
    if (tone === "crimson") {
      bg = "rgba(210, 58, 46, 0.34)";
      border = "rgba(244, 114, 100, 0.72)";
      fg = "#FFB2A8";
      glow = "rgba(238, 91, 77, 0.32)";
    } else if (tone === "gold") {
      bg = "rgba(198, 176, 131, 0.26)";
      border = "rgba(214, 192, 146, 0.66)";
      fg = "#F2DFB4";
      glow = "rgba(198, 176, 131, 0.24)";
    } else if (tone === "slate") {
      bg = "rgba(242, 240, 234, 0.12)";
      border = "rgba(210, 216, 226, 0.42)";
      fg = "#EDEBE4";
      glow = "rgba(0, 0, 0, 0.36)";
    }

    ctx.shadowColor = glow;
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    drawRoundedRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + pw / 2, y + 1);
    ctx.restore();
    return pw;
  }

  async function renderShareCard(options) {
    const D = global.DebtDividendData;
    const copy = D.COPY;
    const aspect = options.aspect === "16x9" ? "16x9" : "4x5";
    const nickname = (options.nickname || "").trim() || copy.nicknamePlaceholder;
    const amountFen = Number(options.amountFen || 1744968);
    const amountStr = "−¥" + D.formatRmbFen(amountFen);
    const tier = D.classifyTier(amountFen);
    const serial = D.formatCheckedSerial(options.serial || "EG-2026-00001");
    const heroImg = options.heroImg || null;

    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (_) {}
    }

    const W = 1200;
    const H = aspect === "16x9" ? 675 : 1500;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Locked pure black obsidian #0B0D11
    ctx.fillStyle = "#0B0D11";
    ctx.fillRect(0, 0, W, H);

    const gold = "#C6B083";
    const vividRed = "#EE5B4D";
    const ink = "#F2F0EA";
    const bodyInk = "#DCD9D0";
    const muted = "#8A8F9A";

    if (aspect === "4x5") {
      const plateW = 610;
      const photoH = Math.round((plateW - Math.round(plateW * 0.022) * 2) * (1140 / 1080));
      const plateX = Math.round((W - plateW) / 2);
      const plateY = 66;
      const plateH = drawMuseumPlate(ctx, heroImg, plateX, plateY, plateW, photoH, copy);
      const baseY = plateY + plateH;

      ctx.fillStyle = gold;
      ctx.font = "400 144px " + SERIF_DISPLAY;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(copy.ticker, W / 2, baseY + 132);

      ctx.fillStyle = vividRed;
      ctx.font = "800 84px " + SANS_STACK;
      ctx.fillText(amountStr, W / 2, baseY + 228);

      // Prominent centered honor title badge on its own row
      drawTierPill(ctx, tier.zh, W / 2, baseY + 298, tier.tone, { fontSize: 33, height: 60, padX: 34, centered: true });

      ctx.fillStyle = ink;
      ctx.font = "700 28px " + SANS_STACK;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(copy.shareUnitLabel, W / 2, baseY + 372);

      ctx.fillStyle = bodyInk;
      ctx.font = "500 28px " + SANS_STACK;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const lines = wrapLines(ctx, copy.punchline, 920);
      let y = baseY + 426;
      for (let i = 0; i < lines.length; i += 1) {
        ctx.fillText(lines[i], W / 2, y);
        y += 44;
      }

      ctx.fillStyle = muted;
      ctx.font = "500 20px " + MONO_STACK;
      ctx.fillText(nickname + "  ·  " + serial, W / 2, H - 56);
    } else {
      const plateW = 430;
      const photoH = Math.round((plateW - Math.round(plateW * 0.022) * 2) * (1140 / 1080));
      const mat = Math.round(plateW * 0.022);
      const barH = Math.round(plateW * 0.082);
      const totalPlateH = mat * 2 + barH * 2 + photoH;
      const plateX = 68;
      const plateY = Math.round((H - totalPlateH) / 2);
      drawMuseumPlate(ctx, heroImg, plateX, plateY, plateW, photoH, copy);

      const rx = 564;
      const rw = W - rx - 60;

      ctx.fillStyle = gold;
      ctx.font = "400 112px " + SERIF_DISPLAY;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(copy.ticker, rx, 198);

      ctx.fillStyle = vividRed;
      ctx.font = "800 72px " + SANS_STACK;
      ctx.fillText(amountStr, rx, 282);

      // Prominent left-aligned honor title badge on its own row
      drawTierPill(ctx, tier.zh, rx, 344, tier.tone, { fontSize: 30, height: 54, padX: 28, centered: false });

      ctx.fillStyle = ink;
      ctx.font = "700 25px " + SANS_STACK;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(copy.shareUnitLabel + "  ·  " + copy.issuerLine, rx, 424);

      ctx.fillStyle = bodyInk;
      ctx.font = "500 24px " + SANS_STACK;
      const lines = wrapLines(ctx, copy.punchline, rw);
      let y = 472;
      for (let i = 0; i < lines.length; i += 1) {
        ctx.fillText(lines[i], rx, y);
        y += 36;
      }

      ctx.fillStyle = muted;
      ctx.font = "500 17px " + MONO_STACK;
      ctx.fillText(nickname + "  ·  " + serial, rx, H - 64);
    }

    return canvas;
  }

  global.DebtDividendCardRenderer = Object.freeze({ renderShareCard });
})(window);
