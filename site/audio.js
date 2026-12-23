/**
 * v6 Locked 2-Stage Audio Engine (Zero Audio Binaries, Zero Console Errors)
 *
 * Stage 1 (Unclaimed / Sealed):
 *   Gentle public-domain Christmas music box ("Jingle Bells", 1857, James Lord Pierpont)
 *   synthesized via Web Audio celesta/music-box tones & delicate sleigh-bell shimmer.
 *   Unlocks gently on first pointerdown if not muted (remembered in localStorage).
 *
 * Stage 2 (Unwrap Click -> 0.18s Vinyl Brake -> Locked《朋友的酒》DJ 0.8X):
 *   Immediately cuts off Jingle Bells with a ~0.18s vinyl-brake pitch-down / record scratch.
 *   - Online (http/https): hands off cleanly to the immediately-mounted official Bilibili embed (BV1sTgo6cE9t)
 *     so there is zero audio clash and zero track switching.
 *   - Offline (file://): silently runs the zero-copyright Web Audio 0.8x retro climax beat under the hood.
 */
(function (global) {
  "use strict";

  const MUTE_KEY = "debt_dividend_audio_muted";
  let ctx = null;
  let masterGain = null;
  let noiseBuf = null;
  let timerId = 0;
  let cutTimeoutId = 0;
  let playing = false;
  let mode = "carol"; // "carol" | "brake" | "bilibili" | "climax"
  let stepIndex = 0;
  let unlockedOnce = false;
  const listeners = new Set();

  // Stage 1: Public-domain "Jingle Bells" (1857)
  const CAROL_STEP_MS = 258;
  const CAROL_MELODY = [
    659.25, 0, 659.25, 0, 659.25, 0, 0, 0,
    659.25, 0, 659.25, 0, 659.25, 0, 0, 0,
    659.25, 0, 783.99, 0, 523.25, 0, 587.33, 0,
    659.25, 0, 0, 0, 0, 0, 0, 0,
    698.46, 0, 698.46, 0, 698.46, 0, 698.46, 0,
    698.46, 0, 659.25, 0, 659.25, 0, 659.25, 659.25,
    659.25, 0, 587.33, 0, 587.33, 0, 659.25, 0,
    587.33, 0, 0, 0, 783.99, 0, 0, 0
  ];
  const CAROL_BASS = {
    0: 261.63, 8: 261.63, 16: 261.63, 24: 261.63,
    32: 174.61, 40: 261.63, 48: 196.00, 56: 196.00
  };

  // Offline-only fallback: zero-copyright heavy 0.8x retro climax beat
  const CLIMAX_STEP_MS = 156.25;
  const CLIMAX_STEPS = 64;
  const BASS_HZ = [
    73.42, 73.42, 87.31, 82.41,
    58.27, 58.27, 65.41, 73.42,
    65.41, 65.41, 73.42, 82.41,
    55.00, 55.00, 65.41, 69.30
  ];
  const BRASS_CHORDS = [
    [146.83, 220.00, 293.66, 349.23, 440.00],
    [116.54, 174.61, 233.08, 293.66, 349.23],
    [130.81, 196.00, 261.63, 329.63, 392.00],
    [110.00, 164.81, 220.00, 277.18, 329.63]
  ];

  function isMutedPref() {
    try {
      return global.localStorage && global.localStorage.getItem(MUTE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function setMutedPref(muted) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      }
    } catch (_) {}
  }

  function emitState() {
    const snap = { playing, mode, muted: isMutedPref() };
    listeners.forEach(function (fn) {
      try { fn(snap); } catch (_) {}
    });
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.26;
    masterGain.connect(ctx.destination);

    const sr = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, Math.floor(sr * 0.5), sr);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  function clearTimers() {
    if (timerId) {
      global.clearInterval(timerId);
      timerId = 0;
    }
    if (cutTimeoutId) {
      global.clearTimeout(cutTimeoutId);
      cutTimeoutId = 0;
    }
  }

  function playMusicBoxNote(t, hz, gainPeak) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(hz, t);
    osc2.frequency.setValueAtTime(hz * 2, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainPeak || 0.14, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    osc2.connect(g2);
    osc1.connect(g);
    g2.connect(g);
    g.connect(masterGain);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.65);
    osc2.stop(t + 0.65);
  }

  function playSleighShimmer(t, peak) {
    if (!noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 6800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak || 0.045, t + 0.014);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    src.start(t);
    src.stop(t + 0.13);
  }

  function tickCarol() {
    if (!playing || mode !== "carol" || !ctx) return;
    const t = ctx.currentTime + 0.025;
    const s = stepIndex % CAROL_MELODY.length;
    if (CAROL_MELODY[s] > 0) playMusicBoxNote(t, CAROL_MELODY[s], 0.14);
    if (CAROL_BASS[s]) playMusicBoxNote(t, CAROL_BASS[s], 0.075);
    if (s % 4 === 0) playSleighShimmer(t, 0.04);
    stepIndex = (stepIndex + 1) % CAROL_MELODY.length;
  }

  function playVinylBrake() {
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(92, t + 0.15);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2200, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.15);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.17);

    if (noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(3100, t);
      bp.frequency.exponentialRampToValueAtTime(480, t + 0.14);
      bp.Q.value = 3.0;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.24, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(masterGain);
      src.start(t);
      src.stop(t + 0.16);
    }
  }

  function playHeavyKick(t) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.15);
    g.gain.setValueAtTime(0.82, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  function playHeavyRim(t) {
    if (!noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.30, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(t);
    src.stop(t + 0.14);
  }

  function playSubBass(t, hz) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(hz, t);
    lp.type = "lowpass";
    lp.frequency.value = 310;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.40, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.56);
    osc.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.58);
  }

  function playBrassyPad(t, freqs) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(480, t);
    lp.frequency.linearRampToValueAtTime(1600, t + 0.28);
    lp.frequency.exponentialRampToValueAtTime(600, t + 2.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.13, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    lp.connect(g);
    g.connect(masterGain);
    for (let i = 0; i < freqs.length; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.detune.value = (i - 2) * 5;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 2.45);
    }
  }

  function tickClimax() {
    if (!playing || mode !== "climax" || !ctx) return;
    const t = ctx.currentTime + 0.025;
    const s = stepIndex % CLIMAX_STEPS;
    const barStep = s % 16;
    if (barStep === 0 || barStep === 8 || barStep === 14) playHeavyKick(t);
    if (barStep === 4 || barStep === 12) playHeavyRim(t);
    if (barStep % 4 === 2) playSleighShimmer(t, 0.055);
    if (barStep % 4 === 0) playSubBass(t, BASS_HZ[Math.floor(s / 4) % BASS_HZ.length]);
    if (barStep === 0) playBrassyPad(t, BRASS_CHORDS[Math.floor(s / 16) % BRASS_CHORDS.length]);
    stepIndex = (stepIndex + 1) % CLIMAX_STEPS;
  }

  function startCarol(respectMute) {
    if (respectMute && isMutedPref()) {
      mode = "carol";
      playing = false;
      emitState();
      return false;
    }
    try {
      clearTimers();
      const c = ensureContext();
      if (!c) return false;
      if (c.state === "suspended" && typeof c.resume === "function") {
        c.resume().catch(function () {});
      }
      mode = "carol";
      playing = true;
      stepIndex = 0;
      tickCarol();
      timerId = global.setInterval(tickCarol, CAROL_STEP_MS);
      emitState();
      return true;
    } catch (_) {
      playing = false;
      emitState();
      return false;
    }
  }

  function startOfflineClimax() {
    if (isMutedPref()) {
      mode = "climax";
      playing = false;
      emitState();
      return false;
    }
    try {
      clearTimers();
      const c = ensureContext();
      if (!c) return false;
      if (c.state === "suspended" && typeof c.resume === "function") {
        c.resume().catch(function () {});
      }
      mode = "climax";
      playing = true;
      stepIndex = 0;
      tickClimax();
      timerId = global.setInterval(tickClimax, CLIMAX_STEP_MS);
      emitState();
      return true;
    } catch (_) {
      playing = false;
      emitState();
      return false;
    }
  }

  /**
   * Unwrap hard-cut transition:
   * - Stops Jingle Bells -> 0.18s vinyl brake + silence
   * - If online (useBilibiliEmbed=true): hands off to immediately-mounted Bilibili BV1sTgo6cE9t (mode="bilibili")
   * - If offline (file://): drops straight into zero-copyright Web Audio 0.8x beat (mode="climax")
   */
  function transitionToStage2(useBilibiliEmbed, onDrop) {
    clearTimers();
    if (isMutedPref()) {
      mode = useBilibiliEmbed ? "bilibili" : "climax";
      playing = false;
      emitState();
      if (typeof onDrop === "function") onDrop(false);
      return false;
    }
    try {
      const c = ensureContext();
      if (c && c.state === "suspended" && typeof c.resume === "function") {
        c.resume().catch(function () {});
      }
      mode = "brake";
      playing = true;
      emitState();
      playVinylBrake();

      cutTimeoutId = global.setTimeout(function () {
        cutTimeoutId = 0;
        if (isMutedPref()) return;
        if (useBilibiliEmbed) {
          mode = "bilibili";
          playing = true;
          emitState();
          if (typeof onDrop === "function") onDrop(true);
        } else {
          startOfflineClimax();
          if (typeof onDrop === "function") onDrop(true);
        }
      }, 190);
      return true;
    } catch (_) {
      mode = useBilibiliEmbed ? "bilibili" : "climax";
      playing = true;
      emitState();
      if (typeof onDrop === "function") onDrop(true);
      return true;
    }
  }

  function stop(persistMute) {
    clearTimers();
    playing = false;
    if (persistMute) setMutedPref(true);
    emitState();
  }

  function toggleCarol() {
    if (playing && mode === "carol") {
      stop(true);
      return false;
    }
    setMutedPref(false);
    return startCarol(false);
  }

  function toggleStage2Mute(useBilibiliEmbed) {
    if (playing) {
      stop(true);
      return false;
    }
    setMutedPref(false);
    if (useBilibiliEmbed) {
      mode = "bilibili";
      playing = true;
      emitState();
      return true;
    }
    return startOfflineClimax();
  }

  function bindAutoUnlock(getStageFn) {
    if (unlockedOnce) return;
    unlockedOnce = true;
    const onFirstPointer = function () {
      document.removeEventListener("pointerdown", onFirstPointer, true);
      if (isMutedPref() || playing) return;
      const st = typeof getStageFn === "function" ? getStageFn() : "sealed";
      if (st === "sealed") startCarol(true);
    };
    document.addEventListener("pointerdown", onFirstPointer, { capture: true, passive: true });
  }

  function getState() {
    return { playing, mode, muted: isMutedPref() };
  }

  function onChange(fn) {
    if (typeof fn === "function") listeners.add(fn);
  }

  global.DebtDividendAudio = Object.freeze({
    startCarol,
    transitionToStage2,
    stop,
    toggleCarol,
    toggleStage2Mute,
    bindAutoUnlock,
    getState,
    isPlaying: function () { return playing; },
    onChange
  });
})(window);
