/**
 * debt-dividend — Zero-dependency Cloudflare Worker + D1 backend.
 *   - GET  /api/me
 *   - POST /api/event
 *   - POST /api/claim        (one claim per person: client token + stable IP hash)
 *   - GET  /api/leaderboard  (cumulative, sorted by amount_fen DESC, seq ASC)
 *   - GET  /api/stats
 *
 * Privacy-by-design:
 * - NEVER stores raw client IP addresses (salted SHA-256 ip_hash only).
 * - Requires a non-empty display name (1-16 chars); strictly rejects real PII fields with HTTP 400.
 * - Claiming does not use GitHub OAuth or Star verification.
 */

const VALID_EVENTS = new Set(["page_view", "claim_click", "star_click", "skip_click", "share_download"]);
const VALID_MODES = new Set(["0-14", "0-15", "all"]);
const FORBIDDEN_PII_KEYS = new Set([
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
const NAME_MAX_CHARS = 16;
const NAME_REQUIRED_ERROR = "请先填写姓名";
const ALREADY_CLAIMED_ERROR = "每人只能领取一次";

const TIERS = [
  { id: "jackpot", minFen: 5000000, zh: "天选大冤种 · 高倍暴击" },
  { id: "limited", minFen: 1800001, zh: "限量接盘位" },
  { id: "decent", minFen: 600000, zh: "体面均摊员" },
  { id: "passerby", minFen: 300000, zh: "路过分摊员" },
  { id: "mini", minFen: 0, zh: "赛博小债主" }
];

let schemaReady = false;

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

export function normalizeDisplayName(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/[\r\n\t]+/g, " ");
  return Array.from(cleaned).slice(0, NAME_MAX_CHARS).join("");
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
  if (raw.length > MAX_BODY_BYTES) return { error: "请求内容过大", status: 413 };
  let parsed;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    return { error: "请求格式无效", status: 400 };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "请求格式无效", status: 400 };
  }
  for (const key of Object.keys(parsed)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      return { error: "不接受身份证号、手机号等隐私字段", status: 400 };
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

function rawClientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "0.0.0.0";
}

async function hashIpDaily(request, env) {
  const utcDay = new Date().toISOString().slice(0, 10);
  const salt = String(env.IP_HASH_SALT || "debt-dividend-default-daily-salt");
  return sha256Hex(salt + ":" + utcDay + ":" + rawClientIp(request));
}

async function hashIpStable(request, env) {
  const salt = String(env.IP_HASH_SALT || "debt-dividend-default-daily-salt");
  return sha256Hex(salt + ":claim-ip:" + rawClientIp(request));
}

async function runSql(db, sql) {
  try {
    await db.prepare(sql).run();
    return true;
  } catch (_) {
    return false;
  }
}

async function ensureSchema(db) {
  if (schemaReady || !db) return;
  await runSql(
    db,
    "CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0)"
  );
  await runSql(
    db,
    "CREATE TABLE IF NOT EXISTS claims (" +
      "seq INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "client_hash TEXT NOT NULL UNIQUE, " +
      "serial TEXT NOT NULL UNIQUE, " +
      "amount_fen INTEGER NOT NULL UNIQUE, " +
      "tier_id TEXT NOT NULL, " +
      "nickname TEXT NOT NULL, " +
      "mode TEXT NOT NULL DEFAULT '0-14', " +
      "perk_id TEXT NOT NULL DEFAULT 'skyline-view', " +
      "claim_via TEXT NOT NULL DEFAULT 'direct', " +
      "created_at TEXT NOT NULL" +
    ")"
  );
  await runSql(
    db,
    "CREATE TABLE IF NOT EXISTS ip_rate_limits (" +
      "ip_hash TEXT NOT NULL, utc_day TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (ip_hash, utc_day)" +
    ")"
  );
  await runSql(db, "CREATE INDEX IF NOT EXISTS idx_claims_rank ON claims (amount_fen DESC, seq ASC)");
  await runSql(db, "CREATE INDEX IF NOT EXISTS idx_claims_created_at ON claims (created_at)");
  await runSql(db, "CREATE INDEX IF NOT EXISTS idx_rate_limits_day ON ip_rate_limits (utc_day)");
  // Duplicate-column errors are ignored so existing production D1 stays compatible.
  await runSql(db, "ALTER TABLE claims ADD COLUMN ip_hash TEXT");
  await runSql(db, "CREATE INDEX IF NOT EXISTS idx_claims_ip_hash ON claims(ip_hash)");
  await runSql(db, "CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_ip_hash_unique ON claims(ip_hash) WHERE ip_hash IS NOT NULL");
  schemaReady = true;
}

async function checkIpRateLimitD1(db, request, env) {
  const utcDay = new Date().toISOString().slice(0, 10);
  const ipHash = await hashIpDaily(request, env);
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
    nickname: row.nickname || "",
    amountFen: fen,
    tierId: row.tier_id || tier.id,
    tierZh: tier.zh,
    modeId: row.mode || "0-14",
    perkId: row.perk_id || "skyline-view",
    claimVia: row.claim_via || "direct",
    claimedAt: row.created_at,
    source: "live"
  };
}

async function bumpCounter(db, key, delta) {
  await db
    .prepare(
      "INSERT INTO counters (key, value) VALUES (?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = value + ?"
    )
    .bind(key, delta, delta)
    .run();
}

async function readClaimTotalsD1(db) {
  const claimsRow = await db.prepare("SELECT COUNT(*) AS cnt FROM claims").first();
  let totalAmountFen = 0;
  try {
    const sumRow = await db.prepare("SELECT COALESCE(SUM(amount_fen), 0) AS total FROM claims").first();
    totalAmountFen = Number(sumRow?.total || 0);
  } catch (_) {
    totalAmountFen = 0;
  }
  return {
    totalClaims: Number(claimsRow?.cnt || 0),
    totalAmountFen
  };
}

async function readStatsD1(db) {
  const countersRes = await db.prepare("SELECT key, value FROM counters").all();
  const map = { page_view: 0, claim_click: 0, star_click: 0, skip_click: 0, share_download: 0 };
  for (const r of countersRes.results || []) {
    if (r.key in map) map[r.key] = Number(r.value || 0);
  }
  const totals = await readClaimTotalsD1(db);
  const totalClicks = map.claim_click + map.star_click + map.skip_click;
  const claimCtr = map.page_view > 0 ? Number((totalClicks / map.page_view).toFixed(4)) : 0;

  return {
    pageViews: map.page_view,
    starClicks: map.star_click,
    skipClicks: map.skip_click,
    claimClicks: totalClicks,
    shareDownloads: map.share_download,
    totalClaims: totals.totalClaims,
    totalAmountFen: totals.totalAmountFen,
    claimCtr,
    ctr: claimCtr,
    authEnabled: false,
    starCheckRequired: false,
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

async function findClaimByClientHash(db, clientHash) {
  return db.prepare("SELECT * FROM claims WHERE client_hash = ?").bind(clientHash).first();
}

async function findClaimByIpHash(db, ipHash) {
  if (!ipHash) return null;
  try {
    return await db.prepare("SELECT * FROM claims WHERE ip_hash = ?").bind(ipHash).first();
  } catch (_) {
    return null;
  }
}

async function claimPayload(db, row, alreadyClaimed) {
  const [myRank, totals, stats] = await Promise.all([
    getRankForRowD1(db, row),
    readClaimTotalsD1(db),
    readStatsD1(db)
  ]);
  const payload = {
    alreadyClaimed,
    claim: rowToClaim(row),
    myRank,
    totalClaims: totals.totalClaims,
    totalAmountFen: totals.totalAmountFen,
    stats
  };
  if (alreadyClaimed) {
    payload.error = ALREADY_CLAIMED_ERROR;
    payload.message = ALREADY_CLAIMED_ERROR;
  }
  return payload;
}

async function handleClaim(request, env) {
  const allowed = await checkIpRateLimitD1(env.DB, request, env);
  if (!allowed) return jsonResponse({ error: "今日请求过于频繁，请稍后再试" }, 429, request, env);

  const parsed = await parseJsonBody(request);
  if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

  const token = extractClientToken(request, parsed.data);
  if (!token || token.length < 4 || token.length > 160) {
    return jsonResponse({ error: "缺少有效的设备标识" }, 400, request, env);
  }

  const displayName = normalizeDisplayName(parsed.data.nickname || parsed.data.name || "");
  const clientHash = await hashClientToken(token, env);
  const ipHash = await hashIpStable(request, env);

  const existingByToken = await findClaimByClientHash(env.DB, clientHash);
  if (existingByToken) {
    return jsonResponse(await claimPayload(env.DB, existingByToken, true), 200, request, env);
  }

  const existingByIp = await findClaimByIpHash(env.DB, ipHash);
  if (existingByIp) {
    return jsonResponse(await claimPayload(env.DB, existingByIp, true), 200, request, env);
  }

  if (!displayName) {
    return jsonResponse({ error: NAME_REQUIRED_ERROR, message: NAME_REQUIRED_ERROR }, 400, request, env);
  }

  const mode = parsed.data.mode && VALID_MODES.has(parsed.data.mode) ? parsed.data.mode : "0-14";
  const perkId = parsed.data.perkId && PERK_ID_RE.test(String(parsed.data.perkId))
    ? String(parsed.data.perkId)
    : "skyline-view";
  const claimVia = "direct";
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
          "INSERT INTO claims (client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at, ip_hash) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(clientHash, serial, amountFen, tier.id, displayName, mode, perkId, claimVia, nowIso, ipHash)
        .run();
      inserted = await findClaimByClientHash(env.DB, clientHash);
      break;
    } catch (_) {
      const raceToken = await findClaimByClientHash(env.DB, clientHash);
      if (raceToken) {
        return jsonResponse(await claimPayload(env.DB, raceToken, true), 200, request, env);
      }
      const raceIp = await findClaimByIpHash(env.DB, ipHash);
      if (raceIp) {
        return jsonResponse(await claimPayload(env.DB, raceIp, true), 200, request, env);
      }
    }
  }

  if (!inserted) {
    return jsonResponse({ error: "领取失败，请稍后再试" }, 500, request, env);
  }

  try {
    await bumpCounter(env.DB, "total_claims", 1);
    await bumpCounter(env.DB, "total_amount_fen", Number(inserted.amount_fen || 0));
    await bumpCounter(env.DB, "claim_click", 1);
  } catch (_) {}

  return jsonResponse(await claimPayload(env.DB, inserted, false), 200, request, env);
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

    await ensureSchema(env.DB);

    if (pathname === "/api/stats" && request.method === "GET") {
      return jsonResponse(await readStatsD1(env.DB), 200, request, env);
    }

    if (pathname === "/api/me" && request.method === "GET") {
      const token = extractClientToken(request, null);
      const totals = await readClaimTotalsD1(env.DB);
      if (!token) {
        const ipHash = await hashIpStable(request, env);
        const byIp = await findClaimByIpHash(env.DB, ipHash);
        if (byIp) {
          const myRank = await getRankForRowD1(env.DB, byIp);
          return jsonResponse(
            {
              claimed: true,
              claim: rowToClaim(byIp),
              myRank,
              totalClaims: totals.totalClaims,
              totalAmountFen: totals.totalAmountFen
            },
            200,
            request,
            env
          );
        }
        return jsonResponse(
          { claimed: false, claim: null, myRank: null, totalClaims: totals.totalClaims, totalAmountFen: totals.totalAmountFen },
          200,
          request,
          env
        );
      }
      const clientHash = await hashClientToken(token, env);
      let row = await findClaimByClientHash(env.DB, clientHash);
      if (!row) {
        const ipHash = await hashIpStable(request, env);
        row = await findClaimByIpHash(env.DB, ipHash);
      }
      if (!row) {
        return jsonResponse(
          { claimed: false, claim: null, myRank: null, totalClaims: totals.totalClaims, totalAmountFen: totals.totalAmountFen },
          200,
          request,
          env
        );
      }
      const myRank = await getRankForRowD1(env.DB, row);
      return jsonResponse(
        {
          claimed: true,
          claim: rowToClaim(row),
          myRank,
          totalClaims: totals.totalClaims,
          totalAmountFen: totals.totalAmountFen
        },
        200,
        request,
        env
      );
    }

    if (pathname === "/api/leaderboard" && request.method === "GET") {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
      const token = extractClientToken(request, null);
      const myHash = token ? await hashClientToken(token, env) : null;
      const ipHash = await hashIpStable(request, env);

      const listRes = await env.DB
        .prepare("SELECT * FROM claims ORDER BY amount_fen DESC, seq ASC LIMIT ?")
        .bind(limit)
        .all();
      const totals = await readClaimTotalsD1(env.DB);

      let myRank = null;
      let me = null;
      if (myHash) me = await findClaimByClientHash(env.DB, myHash);
      if (!me) me = await findClaimByIpHash(env.DB, ipHash);
      if (me) myRank = await getRankForRowD1(env.DB, me);

      const rows = (listRes.results || []).map((r, idx) => ({
        rank: idx + 1,
        seq: Number(r.seq),
        serial: r.serial || formatSerial(r.seq),
        nickname: r.nickname || "",
        amountFen: Number(r.amount_fen),
        tierId: r.tier_id,
        tierZh: classifyTier(r.amount_fen).zh,
        claimedAt: r.created_at,
        isMe: !!(me && r.client_hash === me.client_hash)
      }));

      return jsonResponse(
        {
          rows,
          leaderboard: rows,
          totalClaims: totals.totalClaims,
          totalAmountFen: totals.totalAmountFen,
          myRank
        },
        200,
        request,
        env
      );
    }

    if (pathname === "/api/event" && request.method === "POST") {
      const allowed = await checkIpRateLimitD1(env.DB, request, env);
      if (!allowed) return jsonResponse({ error: "今日请求过于频繁，请稍后再试" }, 429, request, env);

      const parsed = await parseJsonBody(request);
      if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

      const ev = parsed.data.event;
      if (!VALID_EVENTS.has(ev)) {
        return jsonResponse({ error: "无效的事件类型" }, 400, request, env);
      }

      await env.DB
        .prepare(
          "INSERT INTO counters (key, value) VALUES (?, 1) " +
          "ON CONFLICT(key) DO UPDATE SET value = value + 1"
        )
        .bind(ev)
        .run();

      return jsonResponse(await readStatsD1(env.DB), 200, request, env);
    }

    if (pathname === "/api/claim" && request.method === "POST") {
      return handleClaim(request, env);
    }

    return jsonResponse({ error: "Not Found" }, 404, request, env);
  }
};
