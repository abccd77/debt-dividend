import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

/**
 * Minimal in-memory D1 mock supporting counters, claims (UNIQUE client_hash/serial/amount_fen),
 * ip_rate_limits, ORDER BY amount_fen DESC, seq ASC, and rank queries.
 */
function createMockD1() {
  const counters = new Map();
  const claims = []; // { seq, client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at }
  const rateLimits = new Map();
  let autoSeq = 0;

  return {
    _claims: claims,
    _rateLimits: rateLimits,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes("INSERT INTO ip_rate_limits")) {
                const [ipHash, day] = args;
                const k = ipHash + "|" + day;
                rateLimits.set(k, (rateLimits.get(k) || 0) + 1);
                return { success: true };
              }
              if (sql.includes("INSERT INTO counters")) {
                const [key] = args;
                counters.set(key, (counters.get(key) || 0) + 1);
                return { success: true };
              }
              if (sql.includes("INSERT INTO claims")) {
                const [client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at] = args;
                if (claims.some((c) => c.client_hash === client_hash)) {
                  throw new Error("UNIQUE constraint failed: claims.client_hash");
                }
                if (claims.some((c) => c.serial === serial)) {
                  throw new Error("UNIQUE constraint failed: claims.serial");
                }
                if (claims.some((c) => c.amount_fen === amount_fen)) {
                  throw new Error("UNIQUE constraint failed: claims.amount_fen");
                }
                autoSeq += 1;
                claims.push({
                  seq: autoSeq,
                  client_hash,
                  serial,
                  amount_fen,
                  tier_id,
                  nickname,
                  mode,
                  perk_id,
                  claim_via,
                  created_at
                });
                return { success: true };
              }
              throw new Error("Unhandled run SQL: " + sql);
            },
            async first() {
              if (sql.includes("SELECT hits FROM ip_rate_limits")) {
                const [ipHash, day] = args;
                return { hits: rateLimits.get(ipHash + "|" + day) || 0 };
              }
              if (sql.includes("SELECT * FROM claims WHERE client_hash = ?")) {
                const [hash] = args;
                return claims.find((c) => c.client_hash === hash) || null;
              }
              if (sql.includes("SELECT COUNT(*) + 1 AS rk FROM claims")) {
                const [amt, amt2, seq] = args;
                const ahead = claims.filter((c) => c.amount_fen > amt || (c.amount_fen === amt2 && c.seq < seq)).length;
                return { rk: ahead + 1 };
              }
              throw new Error("Unhandled bound first SQL: " + sql);
            },
            async all() {
              if (sql.includes("ORDER BY amount_fen DESC, seq ASC LIMIT ?")) {
                const [limit] = args;
                const sorted = [...claims].sort((a, b) => (b.amount_fen - a.amount_fen) || (a.seq - b.seq));
                return { results: sorted.slice(0, limit) };
              }
              throw new Error("Unhandled bound all SQL: " + sql);
            }
          };
        },
        async first() {
          if (sql.includes("SELECT COUNT(*) AS cnt FROM claims")) {
            return { cnt: claims.length };
          }
          if (sql.includes("SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM claims")) {
            return { next_seq: claims.length ? Math.max(...claims.map((c) => c.seq)) + 1 : 1 };
          }
          throw new Error("Unhandled first SQL: " + sql);
        },
        async all() {
          if (sql.includes("SELECT key, value FROM counters")) {
            return { results: Array.from(counters.entries(), ([key, value]) => ({ key, value })) };
          }
          throw new Error("Unhandled all SQL: " + sql);
        }
      };
    }
  };
}

function makeEnv(db, extra = {}) {
  return {
    DB: db,
    ALLOWED_ORIGINS: "https://abccd77.github.io",
    IP_HASH_SALT: "test-salt-v8",
    TOKEN_HASH_SALT: "test-token-salt-v8",
    RATE_LIMIT_PER_DAY: "50",
    ...extra
  };
}

function makeReq(path, method = "GET", body = null, headers = {}) {
  const init = {
    method,
    headers: {
      Origin: "https://abccd77.github.io",
      "CF-Connecting-IP": "203.0.113.10",
      ...headers
    }
  };
  if (body !== null) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request("https://worker.example" + path, init);
}

test("CORS preflight and API responses explicitly allow X-Client-Token", async () => {
  const env = makeEnv(createMockD1());
  const pre = await worker.fetch(makeReq("/api/me", "OPTIONS"), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://abccd77.github.io");
  assert.ok((pre.headers.get("Access-Control-Allow-Headers") || "").includes("X-Client-Token"));

  const statsRes = await worker.fetch(makeReq("/api/stats", "GET"), env);
  assert.equal(statsRes.status, 200);
  assert.ok((statsRes.headers.get("Access-Control-Allow-Headers") || "").includes("X-Client-Token"));
});

test("Repeat and concurrent POST /api/claim with same UUID token are strictly idempotent (only 1 row)", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const uuid = "550e8400-e29b-41d4-a716-446655440000";

  const [r1, r2] = await Promise.all([
    worker.fetch(makeReq("/api/claim", "POST", { clientToken: uuid, nickname: "平安夜打工人" }), env),
    worker.fetch(makeReq("/api/claim", "POST", { clientToken: uuid, nickname: "平安夜打工人" }), env)
  ]);
  const j1 = await r1.json();
  const j2 = await r2.json();

  assert.equal(db._claims.length, 1);
  assert.equal(j1.claim.serial, j2.claim.serial);
  assert.equal(j1.claim.amountFen, j2.claim.amountFen);
  assert.equal(j1.alreadyClaimed || j2.alreadyClaimed, true);

  // Explicit 3rd repeat call must return alreadyClaimed: true & identical record
  const r3 = await worker.fetch(
    makeReq("/api/claim", "POST", { nickname: "改名重领" }, { "X-Client-Token": uuid }),
    env
  );
  const j3 = await r3.json();
  assert.equal(db._claims.length, 1);
  assert.equal(j3.alreadyClaimed, true);
  assert.equal(j3.claim.serial, j1.claim.serial);
  assert.equal(j3.claim.amountFen, j1.claim.amountFen);
});

test("GET /api/me hydrates existing claim after reload", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const uuid = "11111111-2222-4333-8444-555555555555";

  const before = await (await worker.fetch(makeReq("/api/me", "GET", null, { "X-Client-Token": uuid }), env)).json();
  assert.equal(before.claimed, false);
  assert.equal(before.claim, null);

  const claimed = await (
    await worker.fetch(makeReq("/api/claim", "POST", { clientToken: uuid, nickname: "星河夜航" }), env)
  ).json();
  const after = await (await worker.fetch(makeReq("/api/me", "GET", null, { "X-Client-Token": uuid }), env)).json();
  assert.equal(after.claimed, true);
  assert.equal(after.claim.serial, claimed.claim.serial);
  assert.equal(after.claim.amountFen, claimed.claim.amountFen);
  assert.equal(after.myRank, 1);
  assert.equal(after.totalClaims, 1);
});

test("3 distinct visitors accumulate in GET /api/leaderboard sorted by amount_fen DESC, seq ASC", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const tokens = [
    ["tok-visitor-alpha-001", "打工人老陈"],
    ["tok-visitor-beta-002", "深南路咖啡"],
    ["tok-visitor-gamma-003", "跨年加班王"]
  ];
  for (const [tok, nick] of tokens) {
    const res = await worker.fetch(makeReq("/api/claim", "POST", { clientToken: tok, nickname: nick }), env);
    assert.equal(res.status, 200);
  }

  const lbRes = await worker.fetch(
    makeReq("/api/leaderboard", "GET", null, { "X-Client-Token": tokens[1][0] }),
    env
  );
  const lb = await lbRes.json();
  assert.equal(lb.totalClaims, 3);
  assert.equal(lb.rows.length, 3);
  assert.ok(lb.rows[0].amountFen >= lb.rows[1].amountFen);
  assert.ok(lb.rows[1].amountFen >= lb.rows[2].amountFen);
  assert.equal(typeof lb.myRank, "number");
  const meRow = lb.rows.find((r) => r.isMe);
  assert.ok(meRow);
  assert.equal(meRow.rank, lb.myRank);
});

test("Allows 1-12 char fun nickname while strictly rejecting real PII fields with HTTP 400", async () => {
  const db = createMockD1();
  const env = makeEnv(db);

  const okRes = await worker.fetch(
    makeReq("/api/claim", "POST", { clientToken: "uuid-ok-001", nickname: "圣诞幸运儿十二字测试超长截断" }),
    env
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(Array.from(okJson.claim.nickname).length, 12);

  for (const badBody of [
    { clientToken: "uuid-bad-1", realname: "Alice" },
    { clientToken: "uuid-bad-2", phone: "13800138000" },
    { clientToken: "uuid-bad-3", email: "redacted-placeholder" },
    { clientToken: "uuid-bad-4", idCard: "440301199001011234" },
    { clientToken: "uuid-bad-5", bankCard: "6222020000000000" }
  ]) {
    const res = await worker.fetch(makeReq("/api/claim", "POST", badBody), env);
    assert.equal(res.status, 400);
  }
});

test("IP rate-limit returns 429 and never stores raw IP", async () => {
  const db = createMockD1();
  const env = makeEnv(db, { RATE_LIMIT_PER_DAY: "2" });
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "page_view" }), env)).status, 200);
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "star_click" }), env)).status, 200);
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "share_download" }), env)).status, 429);

  for (const key of db._rateLimits.keys()) {
    assert.ok(!key.includes("203.0.113.10"));
  }
});
