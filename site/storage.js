/**
 * Single-claim-per-browser persistence (localStorage + SameSite=Lax cookie fallback)
 * and ?demo=1 debug helpers. Stores zero PII.
 */
(function (global) {
  "use strict";

  const CLAIM_KEY = "debt_dividend_claim_v2";
  const ANON_ID_KEY = "debt_dividend_anon_id_v1";
  const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

  function isDemoMode() {
    try {
      const params = new URLSearchParams(global.location.search);
      return params.get("demo") === "1";
    } catch (_) {
      return false;
    }
  }

  function readCookie(name) {
    try {
      const prefix = name + "=";
      const parts = document.cookie ? document.cookie.split("; ") : [];
      for (let i = 0; i < parts.length; i += 1) {
        if (parts[i].indexOf(prefix) === 0) {
          return decodeURIComponent(parts[i].slice(prefix.length));
        }
      }
    } catch (_) {}
    return null;
  }

  function writeCookie(name, value, maxAge) {
    try {
      document.cookie =
        name + "=" + encodeURIComponent(value) + "; Path=/; Max-Age=" + String(maxAge) + "; SameSite=Lax";
    } catch (_) {}
  }

  function deleteCookie(name) {
    writeCookie(name, "", 0);
  }

  function sanitizeNickname(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().replace(/[\r\n\t]+/g, " ");
    return Array.from(trimmed).slice(0, 16).join("");
  }

  function validateClaimRecord(obj) {
    if (!obj || typeof obj !== "object") return null;
    if (typeof obj.serial !== "string" || !obj.serial) return null;
    if (typeof obj.modeId !== "string" || !obj.modeId) return null;
    if (typeof obj.perkId !== "string" || !obj.perkId) return null;
    const fen = Number(obj.amountFen) > 0 ? Math.round(Number(obj.amountFen)) : 1122500;
    return {
      serial: obj.serial.slice(0, 40),
      seq: typeof obj.seq === "number" ? obj.seq : null,
      amountFen: fen,
      tierId: typeof obj.tierId === "string" ? obj.tierId : "decent",
      modeId: obj.modeId,
      perkId: obj.perkId,
      nickname: sanitizeNickname(obj.nickname || ""),
      claimVia: obj.claimVia === "skip" ? "skip" : (obj.claimVia === "star" ? "star" : "direct"),
      claimedAt: typeof obj.claimedAt === "string" ? obj.claimedAt : new Date().toISOString(),
      source: obj.source === "live" ? "live" : "local"
    };
  }

  function loadClaim() {
    let raw = null;
    try {
      raw = global.localStorage.getItem(CLAIM_KEY);
    } catch (_) {
      raw = null;
    }
    if (!raw) raw = readCookie(CLAIM_KEY);
    if (!raw) return null;
    try {
      return validateClaimRecord(JSON.parse(raw));
    } catch (_) {
      return null;
    }
  }

  function saveClaim(record) {
    const clean = validateClaimRecord(record);
    if (!clean) return null;
    const serialized = JSON.stringify(clean);
    try {
      global.localStorage.setItem(CLAIM_KEY, serialized);
    } catch (_) {}
    writeCookie(CLAIM_KEY, serialized, COOKIE_MAX_AGE);
    return clean;
  }

  function clearClaim() {
    try {
      global.localStorage.removeItem(CLAIM_KEY);
    } catch (_) {}
    deleteCookie(CLAIM_KEY);
  }

  function generateRandomHex(bytesLen) {
    const bytes = new Uint8Array(bytesLen);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytesLen; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function getOrCreateAnonId() {
    let existing = null;
    try {
      existing = global.localStorage.getItem(ANON_ID_KEY);
    } catch (_) {
      existing = null;
    }
    if (!existing || existing.length < 16) {
      existing = readCookie(ANON_ID_KEY);
    }
    if (existing && existing.length >= 16) {
      try { global.localStorage.setItem(ANON_ID_KEY, existing); } catch (_) {}
      writeCookie(ANON_ID_KEY, existing, COOKIE_MAX_AGE);
      return existing;
    }
    const fresh =
      global.crypto && typeof global.crypto.randomUUID === "function"
        ? global.crypto.randomUUID()
        : generateRandomHex(16);
    try {
      global.localStorage.setItem(ANON_ID_KEY, fresh);
    } catch (_) {}
    writeCookie(ANON_ID_KEY, fresh, COOKIE_MAX_AGE);
    return fresh;
  }

  function generateLocalSerial() {
    return "EG-2026-DEMO-" + generateRandomHex(2).toUpperCase();
  }

  global.DEBT_DIVIDEND_STORAGE = Object.freeze({
    CLAIM_KEY,
    isDemoMode,
    sanitizeNickname,
    loadClaim,
    saveClaim,
    clearClaim,
    getOrCreateAnonId,
    generateLocalSerial
  });
})(window);
