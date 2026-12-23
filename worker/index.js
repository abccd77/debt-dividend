/**
 * debt-dividend v8 — Zero-dependency Cloudflare Worker + D1 backend.
 * Full API parity with server/app.py:
 *   - GET  /api/me
 *   - POST /api/event
 *   - POST /api/claim        (strictly idempotent per clientToken SHA-256 hash)
 *   - GET  /api/leaderboard  (cumulative, sorted by amount_fen DESC, seq ASC)
 *   - GET  /api/stats
 *
 * Privacy-by-design:
 * - NEVER stores raw client IP addresses (daily salted SHA-256 ip_hash only).
 * - Allows 1-12 char non-PII fun nickname; strictly rejects real PII fields with HTTP 400.
 */

const VALID_EVENTS = new Set(["page_view", "claim_click", "star_click", "skip_click", "share_download"]);
const VALID_MODES = new Set(["0-14", "0-15", "all"]);
const FORBIDDEN_PII_KEYS = new Set([
  "name",
  "realname",
  "fullname",
  "phone",
  "mobile",
  "tel",
  "email",
  "mail",
  "idnumber",
  "idcard",
  "ssn",
  "bankcard",
  "cardnumber",
  "address",
  "wechat",
  "qq"
]);
const MAX_BODY_BYTES = 2048;
const DEFAULT_RATE_LIMIT_PER_DAY = 120;
const PERK_ID_RE = /^[a-z0-9-]{2,40}$/i;

const TIERS = [
  { id: "jackpot", minFen: 5000000, zh: "天选大冤种 · 高倍暴击" },
  { id: "limited", minFen: 1800001, zh: "限量接盘位" },
  { id: "decent", minFen: 600000, zh: "体面均摊员" },
  { id: "passerby", minFen: 300000, zh: "路过分摊员" },
  { id: "mini", minFen: 0, zh: "赛博小债主" }
];

export function formatSerial(seq) {
  return "EG-2026-" + String(seq).padStart(5, "0");
}

export function classifyTier(amountFen) {
  const fen = Number(amountFen || 0);
  for (let i = 0; i < TIERS.length; i += 1) {
    if (fen >= TIERS[i].minFen) return TIERS[i];
  }
  return TIERS[TIERS.length - 1];
}

export function drawWeightedAmountFen(rng = Math.random) {
  const r = rng();
  if (r < 0.10) return Math.floor(5000000 + rng() * (8888888 - 5000000 + 1));
  if (r < 0.28) return Math.floor(1800001 + rng() * (4999999 - 1800001 + 1));
  if (r < 0.74) return Math.floor(600000 + rng() * (1500000 - 600000 + 1));
  return Math.floor(150000 + rng() * (599999 - 150000 + 1));
}

function sanitizeNickname(raw) {
  if (typeof raw !== "string") return "圣诞幸运儿";
  const cleaned = raw.trim().replace(/[\r\n\t]+/g, " ");
  const chars = Array.from(cleaned).slice(0, 12).join("");
  return chars || "圣诞幸运儿";
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowedRaw = String(env.ALLOWED_ORIGINS || "*").trim();
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Client-Token, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };

  if (allowedRaw === "*") {
    headers["Access-Control-Allow-Origin"] = "*";
    return headers;
  }
  const allowList = allowedRaw.split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && allowList.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...getCorsHeaders(request, env)
    }
  });
}

async function parseJsonBody(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return { error: "Payload too large", status: 413 };
  let parsed;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    return { error: "Invalid JSON body", status: 400 };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "JSON object required", status: 400 };
  }
  for (const key of Object.keys(parsed)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      return { error: "PII fields are not accepted", status: 400 };
    }
  }
  return { data: parsed };
}

function extractClientToken(request, bodyObj) {
  const hdr = (request.headers.get("X-Client-Token") || "").trim();
  if (hdr) return hdr;
  if (bodyObj && typeof bodyObj.clientToken === "string" && bodyObj.clientToken.trim()) {
    return bodyObj.clientToken.trim();
  }
  if (bodyObj && typeof bodyObj.clientHash === "string" && bodyObj.clientHash.trim()) {
    return bodyObj.clientHash.trim();
  }
  const url = new URL(request.url);
  const q = (url.searchParams.get("clientToken") || "").trim();
  if (q) return q;
  const cookie = request.headers.get("Cookie") || "";
  const m = cookie.match(/(?:^|;\s*)debt_dividend_anon_id_v1=([^;]+)/);
  if (m) {
    try { return decodeURIComponent(m[1]).trim(); } catch { return m[1].trim(); }
  }
  return "";
}

async function hashClientToken(token, env) {
  const salt = String(env.TOKEN_HASH_SALT || env.IP_HASH_SALT || "debt-dividend-v8-token-salt");
  return sha256Hex(salt + ":" + token);
}

async function checkIpRateLimitD1(db, request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  const utcDay = new Date().toISOString().slice(0, 10);
  const salt = String(env.IP_HASH_SALT || "debt-dividend-default-daily-salt");
  const ipHash = await sha256Hex(salt + ":" + utcDay + ":" + ip);
  const limit = Number(env.RATE_LIMIT_PER_DAY || DEFAULT_RATE_LIMIT_PER_DAY);

  await db
    .prepare(
      "INSERT INTO ip_rate_limits (ip_hash, utc_day, hits) VALUES (?, ?, 1) " +
      "ON CONFLICT(ip_hash, utc_day) DO UPDATE SET hits = hits + 1"
    )
    .bind(ipHash, utcDay)
    .run();

  const row = await db
    .prepare("SELECT hits FROM ip_rate_limits WHERE ip_hash = ? AND utc_day = ?")
    .bind(ipHash, utcDay)
    .first();

  return Number(row?.hits || 0) <= limit;
}

function rowToClaim(row) {
  if (!row) return null;
  const fen = Number(row.amount_fen || 0);
  const tier = classifyTier(fen);
  return {
    seq: Number(row.seq),
    serial: row.serial || formatSerial(row.seq),
    nickname: row.nickname || "圣诞幸运儿",
    amountFen: fen,
    tierId: row.tier_id || tier.id,
    tierZh: tier.zh,
    modeId: row.mode || "0-14",
    perkId: row.perk_id || "skyline-view",
    claimVia: row.claim_via || "star",
    claimedAt: row.created_at,
    source: "live"
  };
}

async function readStatsD1(db) {
  const countersRes = await db.prepare("SELECT key, value FROM counters").all();
  const map = { page_view: 0, claim_click: 0, star_click: 0, skip_click: 0, share_download: 0 };
  for (const r of countersRes.results || []) {
    if (r.key in map) map[r.key] = Number(r.value || 0);
  }
  const claimsRow = await db.prepare("SELECT COUNT(*) AS cnt FROM claims").first();
  const totalClaims = Number(claimsRow?.cnt || 0);
  const totalClicks = map.claim_click + map.star_click + map.skip_click;
  const claimCtr = map.page_view > 0 ? Number((totalClicks / map.page_view).toFixed(4)) : 0;
  const starDenom = map.star_click + map.skip_click;
  const starRate = starDenom > 0 ? Number((map.star_click / starDenom).toFixed(4)) : (totalClaims > 0 ? 1 : 0);

  return {
    pageViews: map.page_view,
    starClicks: map.star_click,
    skipClicks: map.skip_click,
    claimClicks: totalClicks,
    shareDownloads: map.share_download,
    totalClaims,
    claimCtr,
    ctr: claimCtr,
    starRate,
    mode: "live"
  };
}

async function getRankForRowD1(db, row) {
  if (!row) return null;
  const r = await db
    .prepare(
      "SELECT COUNT(*) + 1 AS rk FROM claims WHERE amount_fen > ? OR (amount_fen = ? AND seq < ?)"
    )
    .bind(Number(row.amount_fen), Number(row.amount_fen), Number(row.seq))
    .first();
  return Number(r?.rk || 1);
}

async function getTotalClaimsD1(db) {
  const r = await db.prepare("SELECT COUNT(*) AS cnt FROM claims").first();
  return Number(r?.cnt || 0);
}

// ---------------------------------------------------------------------------
// Optional GitHub OAuth cross-device dedup + real Star verification.
// Entirely gated: when GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET are absent,
// every route below stays inert and the anonymous device-token flow is unchanged.
// Least privilege: no OAuth scope is requested. GitHub docs ("Scopes for OAuth apps"):
// "(no scope)" grants read-only access to public information; and listing starred
// repositories notes an authenticated request works "even if the token has no OAuth scopes".
// The GitHub access token is used inside the callback only and never stored.
// ---------------------------------------------------------------------------

const GH_REPO_OWNER = "abccd77";
const GH_REPO_NAME = "debt-dividend";
const GH_STATE_TTL_SEC = 600;
const GH_SESSION_TTL_SEC = 2 * 3600;
const GH_DEFAULT_RETURN_PATH = "/debt-dividend/";
const GH_SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

function isOauthEnabled(env) {
  return Boolean(env && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
}

function base64UrlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrlToken(byteLen = 32) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

function allowedOriginList(env) {
  const raw = String(env.ALLOWED_ORIGINS || "").trim();
  if (!raw || raw === "*") return ["https://abccd77.github.io"];
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function defaultReturnTo(env) {
  return allowedOriginList(env)[0] + GH_DEFAULT_RETURN_PATH;
}

// Strict allowlist: must parse as URL, origin must be in ALLOWED_ORIGINS, no credentials.
function validateReturnTo(raw, env) {
  const fallback = defaultReturnTo(env);
  if (!raw || typeof raw !== "string" || raw.length > 512) return fallback;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return fallback;
  }
  if (u.username || u.password) return fallback;
  if (!allowedOriginList(env).includes(u.origin)) return fallback;
  if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return fallback;
  u.hash = "";
  return u.toString();
}

function redirectResponse(location) {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
  });
}

function redirectWithFragment(returnTo, params) {
  const frag = Object.keys(params)
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k]))
    .join("&");
  return redirectResponse(returnTo + "#" + frag);
}

function callbackUrl(request) {
  const u = new URL(request.url);
  return u.origin + "/api/auth/github/callback";
}

function extractBearer(request) {
  const h = (request.headers.get("Authorization") || "").trim();
  const m = h.match(/^Bearer\s+(\S+)$/i);
  if (!m) return "";
  return GH_SESSION_TOKEN_RE.test(m[1]) ? m[1] : "";
}

async function hashSessionToken(token, env) {
  const secret = String(env.SESSION_SECRET || env.IP_HASH_SALT || "debt-dividend-v8-session-salt");
  return sha256Hex("gh-session:" + secret + ":" + token);
}

async function hashOauthState(state, env) {
  const secret = String(env.SESSION_SECRET || env.IP_HASH_SALT || "debt-dividend-v8-session-salt");
  return sha256Hex("gh-state:" + secret + ":" + state);
}

async function loadGithubSession(request, env) {
  const token = extractBearer(request);
  if (!token) return null;
  const tokenHash = await hashSessionToken(token, env);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB
    .prepare("SELECT * FROM github_sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (Number(row.expires_at) <= now) {
    await env.DB.prepare("DELETE FROM github_sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return row;
}

async function findClaimByGithubUser(db, githubUserId) {
  return db
    .prepare("SELECT * FROM claims WHERE github_user_id = ?")
    .bind(String(githubUserId))
    .first();
}

async function claimPayload(db, row, alreadyClaimed) {
  const [myRank, totalClaims, stats] = await Promise.all([
    getRankForRowD1(db, row),
    getTotalClaimsD1(db),
    readStatsD1(db)
  ]);
  return { alreadyClaimed, claim: rowToClaim(row), myRank, totalClaims, stats };
}

async function handleGithubStart(request, env) {
  if (!isOauthEnabled(env)) {
    return jsonResponse({ error: "auth_not_configured", authEnabled: false }, 503, request, env);
  }
  const url = new URL(request.url);
  const returnTo = validateReturnTo(url.searchParams.get("return_to"), env);
  const state = randomUrlToken(32);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(now).run();
  await env.DB
    .prepare("INSERT INTO oauth_states (state_hash, return_to, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await hashOauthState(state, env), returnTo, now, now + GH_STATE_TTL_SEC)
    .run();

  // No "scope" parameter on purpose (least privilege, see note above).
  const auth = new URL("https://github.com/login/oauth/authorize");
  auth.searchParams.set("client_id", String(env.GITHUB_CLIENT_ID));
  auth.searchParams.set("redirect_uri", callbackUrl(request));
  auth.searchParams.set("state", state);
  auth.searchParams.set("allow_signup", "false");
  return redirectResponse(auth.toString());
}

async function githubApiGet(path, accessToken) {
  return fetch("https://api.github.com" + path, {
    method: "GET",
    headers: {
      Authorization: "Bearer " + accessToken,
      Accept: "application/vnd.github+json",
      "User-Agent": "debt-dividend-stats",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
}

async function handleGithubCallback(request, env) {
  if (!isOauthEnabled(env)) {
    return jsonResponse({ error: "auth_not_configured", authEnabled: false }, 503, request, env);
  }
  const url = new URL(request.url);
  const state = (url.searchParams.get("state") || "").trim();
  const code = (url.searchParams.get("code") || "").trim();
  const ghError = url.searchParams.get("error");
  const now = Math.floor(Date.now() / 1000);

  if (!state || state.length > 128) {
    return jsonResponse({ error: "invalid_state" }, 400, request, env);
  }
  const stateHash = await hashOauthState(state, env);
  const stateRow = await env.DB
    .prepare("SELECT * FROM oauth_states WHERE state_hash = ?")
    .bind(stateHash)
    .first();
  if (!stateRow) {
    return jsonResponse({ error: "invalid_state" }, 400, request, env);
  }
  // Single use: consume immediately.
  await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ?").bind(stateHash).run();
  const returnTo = validateReturnTo(stateRow.return_to, env);
  if (Number(stateRow.expires_at) <= now) {
    return redirectWithFragment(returnTo, { gh_error: "state_expired" });
  }
  if (ghError || !code) {
    return redirectWithFragment(returnTo, { gh_error: ghError === "access_denied" ? "access_denied" : "missing_code" });
  }

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "debt-dividend-stats" },
      body: JSON.stringify({
        client_id: String(env.GITHUB_CLIENT_ID),
        client_secret: String(env.GITHUB_CLIENT_SECRET),
        code,
        redirect_uri: callbackUrl(request)
      })
    });
    const tokenJson = tokenRes.ok ? await tokenRes.json() : null;
    const accessToken = tokenJson && typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
    if (!accessToken) {
      return redirectWithFragment(returnTo, { gh_error: "token_exchange_failed" });
    }

    const userRes = await githubApiGet("/user", accessToken);
    if (!userRes.ok) return redirectWithFragment(returnTo, { gh_error: "user_lookup_failed" });
    const user = await userRes.json();
    const githubUserId = user && (typeof user.id === "number" || typeof user.id === "string") ? String(user.id) : "";
    const githubLogin = user && typeof user.login === "string" ? user.login.slice(0, 64) : "";
    if (!githubUserId) return redirectWithFragment(returnTo, { gh_error: "user_lookup_failed" });

    // Real Star check, read-only. 204 = starred, 404 = not starred.
    const starRes = await githubApiGet(
      "/user/starred/" + GH_REPO_OWNER + "/" + GH_REPO_NAME,
      accessToken
    );
    let starred;
    if (starRes.status === 204) starred = 1;
    else if (starRes.status === 404) starred = 0;
    else return redirectWithFragment(returnTo, { gh_error: "star_check_failed" });

    const sessionToken = randomUrlToken(32);
    await env.DB.prepare("DELETE FROM github_sessions WHERE expires_at <= ?").bind(now).run();
    await env.DB
      .prepare(
        "INSERT INTO github_sessions (token_hash, github_user_id, github_login, access_token_enc, starred, starred_verified_at, created_at, expires_at) " +
        "VALUES (?, ?, ?, NULL, ?, ?, ?, ?)"
      )
      .bind(await hashSessionToken(sessionToken, env), githubUserId, githubLogin, starred, now, now, now + GH_SESSION_TTL_SEC)
      .run();

    return redirectWithFragment(returnTo, { gh_session: sessionToken });
  } catch (_) {
    return redirectWithFragment(returnTo, { gh_error: "oauth_failed" });
  }
}

async function handleAuthMe(request, env) {
  if (!isOauthEnabled(env)) {
    return jsonResponse({ authenticated: false, authEnabled: false }, 200, request, env);
  }
  const session = await loadGithubSession(request, env);
  if (!session) {
    return jsonResponse({ authenticated: false, authEnabled: true }, 401, request, env);
  }
  const row = await findClaimByGithubUser(env.DB, session.github_user_id);
  const myRank = row ? await getRankForRowD1(env.DB, row) : null;
  return jsonResponse(
    {
      authenticated: true,
      authEnabled: true,
      login: session.github_login,
      userId: String(session.github_user_id),
      starred: Number(session.starred) === 1,
      starredVerifiedAt: session.starred_verified_at ? Number(session.starred_verified_at) : null,
      expiresAt: Number(session.expires_at),
      alreadyClaimed: Boolean(row),
      claim: row ? rowToClaim(row) : null,
      myRank
    },
    200,
    request,
    env
  );
}

async function handleAuthLogout(request, env) {
  const token = extractBearer(request);
  if (token && env.DB) {
    await env.DB
      .prepare("DELETE FROM github_sessions WHERE token_hash = ?")
      .bind(await hashSessionToken(token, env))
      .run();
  }
  return jsonResponse({ ok: true, authenticated: false }, 200, request, env);
}

// OAuth-mode claim: requires a valid session verified as starred; dedup on github_user_id.
async function handleOauthClaim(request, env) {
  const allowed = await checkIpRateLimitD1(env.DB, request, env);
  if (!allowed) return jsonResponse({ error: "Daily rate limit exceeded" }, 429, request, env);

  const session = await loadGithubSession(request, env);
  if (!session) {
    return jsonResponse({ error: "github_login_required", authEnabled: true }, 401, request, env);
  }

  const parsed = await parseJsonBody(request);
  if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

  const githubUserId = String(session.github_user_id);
  const existingByGh = await findClaimByGithubUser(env.DB, githubUserId);
  if (existingByGh) {
    return jsonResponse(await claimPayload(env.DB, existingByGh, true), 200, request, env);
  }

  if (Number(session.starred) !== 1) {
    return jsonResponse({ error: "star_required", starred: false, login: session.github_login }, 403, request, env);
  }

  const mode = parsed.data.mode && VALID_MODES.has(parsed.data.mode) ? parsed.data.mode : "0-14";
  const perkId = parsed.data.perkId && PERK_ID_RE.test(String(parsed.data.perkId))
    ? String(parsed.data.perkId)
    : "skyline-view";
  const nickname = sanitizeNickname(parsed.data.nickname);
  const claimVia = parsed.data.claimVia === "skip" ? "skip" : "star";
  // Stable per-account client_hash keeps the legacy UNIQUE(client_hash) meaningful across devices.
  const clientHash = await sha256Hex("gh-user:" + String(env.IP_HASH_SALT || "") + ":" + githubUserId);
  const verifiedAt = Number(session.starred_verified_at || Math.floor(Date.now() / 1000));
  const nowIso = new Date().toISOString();

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const maxRow = await env.DB.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM claims").first();
    const nextSeq = Number(maxRow?.next_seq || 1);
    const serial = formatSerial(nextSeq);
    const amountFen = drawWeightedAmountFen();
    const tier = classifyTier(amountFen);
    try {
      await env.DB
        .prepare(
          "INSERT INTO claims (client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at, github_user_id, github_login, starred_verified_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(clientHash, serial, amountFen, tier.id, nickname, mode, perkId, claimVia, nowIso, githubUserId, session.github_login, verifiedAt)
        .run();
      const inserted = await env.DB.prepare("SELECT * FROM claims WHERE client_hash = ?").bind(clientHash).first();
      return jsonResponse(await claimPayload(env.DB, inserted, false), 200, request, env);
    } catch (_) {
      const raced = await findClaimByGithubUser(env.DB, githubUserId);
      if (raced) return jsonResponse(await claimPayload(env.DB, raced, true), 200, request, env);
      // serial / amount collision -> retry
    }
  }
  return jsonResponse({ error: "Could not allocate unique claim" }, 500, request, env);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: getCorsHeaders(request, env) });
    }

    if (!env.DB) {
      return jsonResponse({ error: "D1 binding DB is required" }, 500, request, env);
    }

    if (pathname === "/api/stats" && request.method === "GET") {
      const stats = await readStatsD1(env.DB);
      stats.authEnabled = isOauthEnabled(env);
      stats.starCheckRequired = isOauthEnabled(env);
      return jsonResponse(stats, 200, request, env);
    }

    if (pathname === "/api/auth/github/start" && request.method === "GET") {
      return handleGithubStart(request, env);
    }
    if (pathname === "/api/auth/github/callback" && request.method === "GET") {
      return handleGithubCallback(request, env);
    }
    if (pathname === "/api/auth/me" && request.method === "GET") {
      return handleAuthMe(request, env);
    }
    if (pathname === "/api/auth/logout" && request.method === "POST") {
      return handleAuthLogout(request, env);
    }

    if (pathname === "/api/me" && request.method === "GET") {
      const token = extractClientToken(request, null);
      const totalClaims = await getTotalClaimsD1(env.DB);
      if (!token) {
        return jsonResponse({ claimed: false, claim: null, myRank: null, totalClaims }, 200, request, env);
      }
      const clientHash = await hashClientToken(token, env);
      const row = await env.DB
        .prepare("SELECT * FROM claims WHERE client_hash = ?")
        .bind(clientHash)
        .first();
      if (!row) {
        return jsonResponse({ claimed: false, claim: null, myRank: null, totalClaims }, 200, request, env);
      }
      const myRank = await getRankForRowD1(env.DB, row);
      return jsonResponse(
        { claimed: true, claim: rowToClaim(row), myRank, totalClaims },
        200,
        request,
        env
      );
    }

    if (pathname === "/api/leaderboard" && request.method === "GET") {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 30)));
      const token = extractClientToken(request, null);
      const myHash = token ? await hashClientToken(token, env) : null;

      const listRes = await env.DB
        .prepare("SELECT * FROM claims ORDER BY amount_fen DESC, seq ASC LIMIT ?")
        .bind(limit)
        .all();
      const totalClaims = await getTotalClaimsD1(env.DB);

      let myRank = null;
      if (myHash) {
        const me = await env.DB
          .prepare("SELECT * FROM claims WHERE client_hash = ?")
          .bind(myHash)
          .first();
        if (me) myRank = await getRankForRowD1(env.DB, me);
      }

      const rows = (listRes.results || []).map((r, idx) => ({
        rank: idx + 1,
        seq: Number(r.seq),
        serial: r.serial || formatSerial(r.seq),
        nickname: r.nickname || "圣诞幸运儿",
        amountFen: Number(r.amount_fen),
        tierId: r.tier_id,
        tierZh: classifyTier(r.amount_fen).zh,
        claimedAt: r.created_at,
        isMe: !!(myHash && r.client_hash === myHash)
      }));

      return jsonResponse({ rows, leaderboard: rows, totalClaims, myRank }, 200, request, env);
    }

    if (pathname === "/api/event" && request.method === "POST") {
      const allowed = await checkIpRateLimitD1(env.DB, request, env);
      if (!allowed) return jsonResponse({ error: "Daily rate limit exceeded" }, 429, request, env);

      const parsed = await parseJsonBody(request);
      if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

      const ev = parsed.data.event;
      if (!VALID_EVENTS.has(ev)) {
        return jsonResponse({ error: "Invalid event type" }, 400, request, env);
      }

      await env.DB
        .prepare(
          "INSERT INTO counters (key, value) VALUES (?, 1) " +
          "ON CONFLICT(key) DO UPDATE SET value = value + 1"
        )
        .bind(ev)
        .run();

      const stats = await readStatsD1(env.DB);
      return jsonResponse(stats, 200, request, env);
    }

    if (pathname === "/api/claim" && request.method === "POST") {
      if (isOauthEnabled(env)) {
        return handleOauthClaim(request, env);
      }
      const allowed = await checkIpRateLimitD1(env.DB, request, env);
      if (!allowed) return jsonResponse({ error: "Daily rate limit exceeded" }, 429, request, env);

      const parsed = await parseJsonBody(request);
      if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

      const token = extractClientToken(request, parsed.data);
      if (!token || token.length < 4 || token.length > 160) {
        return jsonResponse({ error: "Valid anonymous clientToken is required" }, 400, request, env);
      }

      const mode = parsed.data.mode && VALID_MODES.has(parsed.data.mode) ? parsed.data.mode : "0-14";
      const perkId = parsed.data.perkId && PERK_ID_RE.test(String(parsed.data.perkId))
        ? String(parsed.data.perkId)
        : "skyline-view";
      const nickname = sanitizeNickname(parsed.data.nickname);
      const claimVia = parsed.data.claimVia === "skip" ? "skip" : "star";

      const clientHash = await hashClientToken(token, env);
      const existing = await env.DB
        .prepare("SELECT * FROM claims WHERE client_hash = ?")
        .bind(clientHash)
        .first();
      if (existing) {
        const [myRank, totalClaims, stats] = await Promise.all([
          getRankForRowD1(env.DB, existing),
          getTotalClaimsD1(env.DB),
          readStatsD1(env.DB)
        ]);
        return jsonResponse(
          { alreadyClaimed: true, claim: rowToClaim(existing), myRank, totalClaims, stats },
          200,
          request,
          env
        );
      }

      const nowIso = new Date().toISOString();
      let inserted = null;
      for (let attempt = 0; attempt < 24; attempt += 1) {
        const maxRow = await env.DB.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM claims").first();
        const nextSeq = Number(maxRow?.next_seq || 1);
        const serial = formatSerial(nextSeq);
        const amountFen = drawWeightedAmountFen();
        const tier = classifyTier(amountFen);

        try {
          await env.DB
            .prepare(
              "INSERT INTO claims (client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at) " +
              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )
            .bind(clientHash, serial, amountFen, tier.id, nickname, mode, perkId, claimVia, nowIso)
            .run();
          inserted = await env.DB
            .prepare("SELECT * FROM claims WHERE client_hash = ?")
            .bind(clientHash)
            .first();
          break;
        } catch (err) {
          // Concurrent duplicate claim for same client_hash -> idempotently return existing row!
          const raceExisting = await env.DB
            .prepare("SELECT * FROM claims WHERE client_hash = ?")
            .bind(clientHash)
            .first();
          if (raceExisting) {
            const [myRank, totalClaims, stats] = await Promise.all([
              getRankForRowD1(env.DB, raceExisting),
              getTotalClaimsD1(env.DB),
              readStatsD1(env.DB)
            ]);
            return jsonResponse(
              { alreadyClaimed: true, claim: rowToClaim(raceExisting), myRank, totalClaims, stats },
              200,
              request,
              env
            );
          }
          // Otherwise rare amount_fen / serial collision -> retry
        }
      }

      if (!inserted) {
        return jsonResponse({ error: "Could not allocate unique claim" }, 500, request, env);
      }

      const [myRank, totalClaims, stats] = await Promise.all([
        getRankForRowD1(env.DB, inserted),
        getTotalClaimsD1(env.DB),
        readStatsD1(env.DB)
      ]);
      return jsonResponse(
        { alreadyClaimed: false, claim: rowToClaim(inserted), myRank, totalClaims, stats },
        200,
        request,
        env
      );
    }

    return jsonResponse({ error: "Not Found" }, 404, request, env);
  }
};
