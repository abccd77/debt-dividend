/**
 * Unified backend client supporting:
 * 1. Explicit CONFIG.statsEndpoint (e.g. Cloudflare Worker)
 * 2. Auto-detected same-origin local server (python3 server/app.py on 127.0.0.1)
 * 3. Honest offline/static mode (zero fake counters, zero fake leaderboard!)
 */
(function (global) {
  "use strict";

  let detectedSameOrigin = false;

  function getConfiguredEndpoint() {
    const cfg = global.DEBT_DIVIDEND_CONFIG || {};
    const raw = typeof cfg.statsEndpoint === "string" ? cfg.statsEndpoint.trim() : "";
    if (!raw || !/^https?:\/\//i.test(raw)) return "";
    return raw.replace(/\/+$/, "");
  }

  function getRepoUrl() {
    const cfg = global.DEBT_DIVIDEND_CONFIG || {};
    const raw = typeof cfg.repoUrl === "string" ? cfg.repoUrl.trim() : "";
    return /^https?:\/\//i.test(raw) ? raw : "";
  }

  function isHttpOrigin() {
    try {
      return /^https?:$/i.test(global.location.protocol);
    } catch (_) {
      return false;
    }
  }

  function baseUrl() {
    const configured = getConfiguredEndpoint();
    if (configured) return configured;
    return detectedSameOrigin ? "" : null;
  }

  function isLiveEnabled() {
    return Boolean(getConfiguredEndpoint()) || detectedSameOrigin;
  }

  function getClientToken() {
    return global.DEBT_DIVIDEND_STORAGE.getOrCreateAnonId();
  }

  async function probeMe() {
    const configured = getConfiguredEndpoint();
    if (!configured && !isHttpOrigin()) return null;
    const prefix = configured || "";
    try {
      const res = await fetch(prefix + "/api/me", {
        method: "GET",
        headers: { "X-Client-Token": getClientToken() },
        credentials: configured ? "omit" : "same-origin",
        cache: "no-store"
      });
      if (!res.ok) return null;
      const ct = res.headers.get("Content-Type") || "";
      if (!ct.includes("application/json")) return null;
      const data = await res.json();
      if (!configured) detectedSameOrigin = true;
      return data;
    } catch (_) {
      return null;
    }
  }

  async function trackEvent(eventName) {
    const prefix = baseUrl();
    if (prefix === null) return null;
    try {
      const res = await fetch(prefix + "/api/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: prefix ? "omit" : "same-origin",
        body: JSON.stringify({ event: eventName, clientToken: getClientToken() })
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  async function submitClaim(params) {
    const prefix = baseUrl();
    if (prefix === null) return null;
    const res = await fetch(prefix + "/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: prefix ? "omit" : "same-origin",
      body: JSON.stringify({
        clientToken: getClientToken(),
        mode: params.modeId,
        perkId: params.perkId,
        nickname: params.nickname || "",
        claimVia: params.claimVia || "direct"
      })
    });
    if (!res.ok) throw new Error("Claim API HTTP " + res.status);
    return res.json();
  }

  async function fetchLeaderboard() {
    const prefix = baseUrl();
    if (prefix === null) return null;
    try {
      const res = await fetch(prefix + "/api/leaderboard", {
        method: "GET",
        headers: { "X-Client-Token": getClientToken() },
        credentials: prefix ? "omit" : "same-origin",
        cache: "no-store"
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  global.DEBT_DIVIDEND_STATS = Object.freeze({
    isLiveEnabled,
    getRepoUrl,
    probeMe,
    trackEvent,
    submitClaim,
    fetchLeaderboard
  });
})(window);
