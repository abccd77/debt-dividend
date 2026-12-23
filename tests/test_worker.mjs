import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

/**
 * Minimal in-memory D1 mock supporting counters, claims (UNIQUE client_hash/serial/amount_fen),
 * ip_rate_limits, ip_hash lookup, ORDER BY amount_fen DESC, seq ASC, and rank queries.
 */
function createMockD1() {
  const counters = new Map();
  const claims = [];
  const rateLimits = new Map();
  let autoSeq = 0;

  function sqlNorm(sql) {
    return String(sql || "").replace(/\s+/g, " ").trim();
  }

  return {
    _claims: claims,
    _rateLimits: rateLimits,
    _counters: counters,
    prepare(sql) {
      const norm = sqlNorm(sql);
      const unbound = {
        async run() {
          if (
            norm.startsWith("CREATE TABLE IF NOT EXISTS") ||
            norm.startsWith("CREATE INDEX IF NOT EXISTS") ||
            norm.startsWith("ALTER TABLE claims ADD COLUMN")
          ) {
            return { success: true };
          }
          throw new Error("Unhandled unbound run SQL: " + sql);
        },
        async first() {
          if (norm.includes("SELECT COUNT(*) AS cnt FROM claims")) {
            return { cnt: claims.length };
          }
          if (norm.includes("SELECT COALESCE(SUM(amount_fen), 0) AS total FROM claims")) {
            return { total: claims.reduce((sum, c) => sum + Number(c.amount_fen || 0), 0) };
          }
          if (norm.includes("SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM claims")) {
            return { next_seq: claims.length ? Math.max(...claims.map((c) => c.seq)) + 1 : 1 };
          }
          throw new Error("Unhandled first SQL: " + sql);
        },
        async all() {
          if (norm.includes("SELECT key, value FROM counters")) {
            return { results: Array.from(counters.entries(), ([key, value]) => ({ key, value })) };
          }
          throw new Error("Unhandled all SQL: " + sql);
        }
      };

      return {
        bind(...args) {
          return {
            async run() {
              if (norm.includes("INSERT INTO ip_rate_limits")) {
                const [ipHash, day] = args;
                const k = ipHash + "|" + day;
                rateLimits.set(k, (rateLimits.get(k) || 0) + 1);
                return { success: true };
              }
              if (norm.includes("INSERT INTO counters")) {
                const [key, value, delta] = args;
                const add = Number(delta != null ? delta : value || 1);
                counters.set(key, (counters.get(key) || 0) + add);
                return { success: true };
              }
              if (norm.includes("INSERT INTO claims")) {
                const [client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at, ip_hash] = args;
                if (claims.some((c) => c.client_hash === client_hash)) {
                  throw new Error("UNIQUE constraint failed: claims.client_hash");
                }
                if (claims.some((c) => c.serial === serial)) {
                  throw new Error("UNIQUE constraint failed: claims.serial");
                }
                if (claims.some((c) => c.amount_fen === amount_fen)) {
                  throw new Error("UNIQUE constraint failed: claims.amount_fen");
                }
                if (ip_hash && claims.some((c) => c.ip_hash === ip_hash)) {
                  throw new Error("UNIQUE constraint failed: claims.ip_hash");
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
                  created_at,
                  ip_hash: ip_hash || null
                });
                return { success: true };
              }
              throw new Error("Unhandled run SQL: " + sql);
            },
            async first() {
              if (norm.includes("SELECT hits FROM ip_rate_limits")) {
                const [ipHash, day] = args;
                return { hits: rateLimits.get(ipHash + "|" + day) || 0 };
              }
              if (norm.includes("SELECT * FROM claims WHERE client_hash = ?")) {
                const [hash] = args;
                return claims.find((c) => c.client_hash === hash) || null;
              }
              if (norm.includes("SELECT * FROM claims WHERE ip_hash = ?")) {
                const [hash] = args;
                return claims.find((c) => c.ip_hash === hash) || null;
              }
              if (norm.includes("SELECT COUNT(*) + 1 AS rk FROM claims")) {
                const [amt, amt2, seq] = args;
                const ahead = claims.filter((c) => c.amount_fen > amt || (c.amount_fen === amt2 && c.seq < seq)).length;
                return { rk: ahead + 1 };
              }
              throw new Error("Unhandled bound first SQL: " + sql);
            },
            async all() {
              if (norm.includes("ORDER BY amount_fen DESC, seq ASC LIMIT ?")) {
                const [limit] = args;
                const sorted = [...claims].sort((a, b) => (b.amount_fen - a.amount_fen) || (a.seq - b.seq));
                return { results: sorted.slice(0, limit) };
              }
              throw new Error("Unhandled bound all SQL: " + sql);
            }
          };
        },
        first: unbound.first,
        all: unbound.all,
        run: unbound.run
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
  const stats = await statsRes.json();
  assert.equal(stats.authEnabled, false);
  assert.equal(stats.starCheckRequired, false);
});

test("POST /api/claim requires a non-empty name and returns a Chinese 400", async () => {
  const env = makeEnv(createMockD1());
  for (const body of [
    { clientToken: "uuid-blank-name-0001" },
    { clientToken: "uuid-blank-name-0002", nickname: "" },
    { clientToken: "uuid-blank-name-0003", nickname: "   " },
    { clientToken: "uuid-blank-name-0004", name: "\t" }
  ]) {
    const res = await worker.fetch(
      makeReq("/api/claim", "POST", body, { "CF-Connecting-IP": "203.0.113." + String(20 + Math.floor(Math.random() * 50)) }),
      env
    );
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.error, "请先填写姓名");
  }
});

test("Claiming works without GitHub OAuth even if OAuth secrets are present", async () => {
  const db = createMockD1();
  const env = makeEnv(db, { GITHUB_CLIENT_ID: "unused", GITHUB_CLIENT_SECRET: "unused" });
  const start = await worker.fetch(makeReq("/api/auth/github/start"), env);
  assert.equal(start.status, 404);

  const claim = await worker.fetch(
    makeReq("/api/claim", "POST", { clientToken: "anon-direct-claim-0001", nickname: "直接领取" }, { "CF-Connecting-IP": "198.51.100.8" }),
    env
  );
  assert.equal(claim.status, 200);
  const json = await claim.json();
  assert.equal(json.alreadyClaimed, false);
  assert.equal(json.claim.nickname, "直接领取");
  assert.equal(db._claims.length, 1);
});

test("Repeat and concurrent POST /api/claim with same UUID token stay one row and return existing claim", async () => {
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

  const r3 = await worker.fetch(
    makeReq("/api/claim", "POST", { nickname: "改名重领" }, { "X-Client-Token": uuid }),
    env
  );
  const j3 = await r3.json();
  assert.equal(db._claims.length, 1);
  assert.equal(j3.alreadyClaimed, true);
  assert.equal(j3.error, "每人只能领取一次");
  assert.equal(j3.claim.serial, j1.claim.serial);
  assert.equal(j3.claim.amountFen, j1.claim.amountFen);
});

test("Same IP hash cannot create a second claim and receives the existing record", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const ip = { "CF-Connecting-IP": "203.0.113.77" };

  const first = await (
    await worker.fetch(makeReq("/api/claim", "POST", { clientToken: "tok-ip-person-aaaa", nickname: "同一网络甲" }, ip), env)
  ).json();
  assert.equal(first.alreadyClaimed, false);

  const secondRes = await worker.fetch(
    makeReq("/api/claim", "POST", { clientToken: "tok-ip-person-bbbb", nickname: "同一网络乙" }, ip),
    env
  );
  const second = await secondRes.json();
  assert.equal(secondRes.status, 200);
  assert.equal(second.alreadyClaimed, true);
  assert.equal(second.error, "每人只能领取一次");
  assert.equal(second.claim.serial, first.claim.serial);
  assert.equal(db._claims.length, 1);
  assert.ok(db._claims[0].ip_hash);
  assert.ok(!String(db._claims[0].ip_hash).includes("203.0.113.77"));
});

test("GET /api/me hydrates existing claim after reload", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const uuid = "11111111-2222-4333-8444-555555555555";
  const ip = { "CF-Connecting-IP": "198.51.100.21" };

  const before = await (await worker.fetch(makeReq("/api/me", "GET", null, { "X-Client-Token": uuid, ...ip }), env)).json();
  assert.equal(before.claimed, false);
  assert.equal(before.claim, null);

  const claimed = await (
    await worker.fetch(makeReq("/api/claim", "POST", { clientToken: uuid, nickname: "星河夜航" }, ip), env)
  ).json();
  const after = await (await worker.fetch(makeReq("/api/me", "GET", null, { "X-Client-Token": uuid, ...ip }), env)).json();
  assert.equal(after.claimed, true);
  assert.equal(after.claim.serial, claimed.claim.serial);
  assert.equal(after.claim.amountFen, claimed.claim.amountFen);
  assert.equal(after.myRank, 1);
  assert.equal(after.totalClaims, 1);
  assert.equal(after.totalAmountFen, claimed.claim.amountFen);
});

test("Distinct visitors accumulate in GET /api/leaderboard and stats totals persist", async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const tokens = [
    ["tok-visitor-alpha-001", "打工人老陈", "203.0.113.31"],
    ["tok-visitor-beta-002", "深南路咖啡", "203.0.113.32"],
    ["tok-visitor-gamma-003", "跨年加班王", "203.0.113.33"]
  ];
  let amountSum = 0;
  for (const [tok, nick, ip] of tokens) {
    const res = await worker.fetch(
      makeReq("/api/claim", "POST", { clientToken: tok, nickname: nick }, { "CF-Connecting-IP": ip }),
      env
    );
    assert.equal(res.status, 200);
    amountSum += (await res.json()).claim.amountFen;
  }

  const lbRes = await worker.fetch(
    makeReq("/api/leaderboard", "GET", null, { "X-Client-Token": tokens[1][0], "CF-Connecting-IP": tokens[1][2] }),
    env
  );
  const lb = await lbRes.json();
  assert.equal(lb.totalClaims, 3);
  assert.equal(lb.totalAmountFen, amountSum);
  assert.equal(lb.rows.length, 3);
  assert.ok(lb.rows[0].amountFen >= lb.rows[1].amountFen);
  assert.ok(lb.rows[1].amountFen >= lb.rows[2].amountFen);
  assert.equal(typeof lb.myRank, "number");
  const meRow = lb.rows.find((r) => r.isMe);
  assert.ok(meRow);
  assert.equal(meRow.rank, lb.myRank);

  const stats = await (await worker.fetch(makeReq("/api/stats"), env)).json();
  assert.equal(stats.totalClaims, 3);
  assert.equal(stats.totalAmountFen, amountSum);
  assert.equal(db._counters.get("total_claims"), 3);
  assert.equal(db._counters.get("total_amount_fen"), amountSum);
});

test("Allows a required display name up to 16 chars while strictly rejecting real PII fields with HTTP 400", async () => {
  const db = createMockD1();
  const env = makeEnv(db);

  const okRes = await worker.fetch(
    makeReq(
      "/api/claim",
      "POST",
      { clientToken: "uuid-ok-001", nickname: "圣诞幸运儿十二字测试超长截断姓名" },
      { "CF-Connecting-IP": "198.51.100.40" }
    ),
    env
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(Array.from(okJson.claim.nickname).length, 16);

  const piiCases = [
    [{ clientToken: "uuid-bad-1", nickname: "甲", realname: "测试甲" }, "198.51.100.41"],
    [{ clientToken: "uuid-bad-2", nickname: "乙", phone: "10000000000" }, "198.51.100.42"],
    [{ clientToken: "uuid-bad-3", nickname: "丙", email: "redacted-placeholder" }, "198.51.100.43"],
    [{ clientToken: "uuid-bad-4", nickname: "丁", idCard: "000000000000000000" }, "198.51.100.44"],
    [{ clientToken: "uuid-bad-5", nickname: "戊", bankCard: "0000000000000000" }, "198.51.100.45"]
  ];
  for (const [badBody, ip] of piiCases) {
    const res = await worker.fetch(makeReq("/api/claim", "POST", badBody, { "CF-Connecting-IP": ip }), env);
    assert.equal(res.status, 400);
  }
});

test("IP rate-limit returns 429 and never stores raw IP", async () => {
  const db = createMockD1();
  const env = makeEnv(db, { RATE_LIMIT_PER_DAY: "2" });
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "page_view" }), env)).status, 200);
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "claim_click" }), env)).status, 200);
  assert.equal((await worker.fetch(makeReq("/api/event", "POST", { event: "share_download" }), env)).status, 429);

  for (const key of db._rateLimits.keys()) {
    assert.ok(!key.includes("203.0.113.10"));
  }
});
