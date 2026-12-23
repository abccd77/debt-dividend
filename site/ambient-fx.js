/**
 * Ambient winter snowfall on #0B0D11 + festive gold & crimson spark burst on unwrap.
 * Low CPU, 60fps requestAnimationFrame, respects prefers-reduced-motion.
 */
(function (global) {
  "use strict";

  function createAmbientFx(canvas) {
    if (!canvas) {
      return { setStage: function () {}, triggerBurst: function () {}, destroy: function () {} };
    }
    const ctx = canvas.getContext("2d");
    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let flakes = [];
    let sparks = [];
    let stage = "sealed";
    let boostUntil = 0;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.max(44, Math.min(62, Math.floor(width / 22)));
      flakes = [];
      for (let i = 0; i < count; i += 1) {
        const depth = Math.random();
        flakes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          r: 0.75 + depth * 1.45,
          vy: 0.18 + depth * 0.36,
          swayAmp: 0.14 + depth * 0.22,
          phase: Math.random() * Math.PI * 2,
          phaseSpeed: 0.006 + Math.random() * 0.008,
          goldTint: Math.random() < 0.40,
          alpha: 0.15 + depth * 0.27
        });
      }
    }

    function triggerBurst(cx, cy) {
      if (reducedMotion) return;
      const ox = typeof cx === "number" ? cx : width / 2;
      const oy = typeof cy === "number" ? cy : height * 0.38;
      boostUntil = performance.now() + 950;
      const palette = [
        "230, 198, 128", // champagne gold
        "198, 176, 131", // antique gold
        "238, 91, 77",   // festive crimson
        "255, 244, 214"  // warm sparkle white
      ];
      for (let i = 0; i < 76; i += 1) {
        const angle = (Math.PI * 2 * i) / 76 + (Math.random() - 0.5) * 0.28;
        const speed = 2.4 + Math.random() * 6.8;
        sparks.push({
          x: ox + (Math.random() - 0.5) * 26,
          y: oy + (Math.random() - 0.5) * 26,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          r: 1.4 + Math.random() * 2.6,
          life: 1.0,
          decay: 0.015 + Math.random() * 0.016,
          rgb: palette[i % palette.length]
        });
      }
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      const now = performance.now();
      const speedMul = now < boostUntil ? 2.6 : 1.0;
      const stageMul = stage === "claimed" ? 0.80 : 1.0;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.vy * speedMul;
        f.phase += f.phaseSpeed * speedMul;
        f.x += Math.sin(f.phase) * f.swayAmp;

        if (f.y > height + 8) {
          f.y = -8;
          f.x = Math.random() * width;
        }
        if (f.x < -8) f.x = width + 8;
        if (f.x > width + 8) f.x = -8;

        const rgb = f.goldTint ? "198, 176, 131" : "245, 242, 236";
        const a = Math.min(0.46, f.alpha * stageMul);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + rgb + "," + a.toFixed(3) + ")";
        ctx.fill();
      }

      // Render festive unwrap burst sparks
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.965;
        s.vy = s.vy * 0.965 + 0.085;
        s.life -= s.decay;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (0.45 + 0.55 * s.life), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + s.rgb + "," + Math.min(0.95, s.life).toFixed(3) + ")";
        ctx.fill();
      }
    }

    function loop() {
      draw();
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(loop);
      } else {
        rafId = 0;
      }
    }

    resize();
    window.addEventListener("resize", resize);
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      draw();
    }

    return {
      setStage: function (s) { stage = s; },
      triggerBurst,
      destroy: function () {
        if (rafId) window.cancelAnimationFrame(rafId);
        window.removeEventListener("resize", resize);
      }
    };
  }

  global.DebtDividendAmbient = Object.freeze({ createAmbientFx });
})(window);
