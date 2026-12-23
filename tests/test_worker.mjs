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

// ---- GitHub OAuth (optional) coverage ----
import { webcrypto } from "node:crypto";

function createOauthMockD1() {
  const base = createMockD1();
  const claims = base._claims;
  const states = new Map();
  const sessions = new Map();
  const basePrepare = base.prepare.bind(base);
  return {
    _claims: claims,
    _rateLimits: base._rateLimits,
    _states: states,
    _sessions: sessions,
    prepare(sql) {
      const norm = sql.replace(/\s+/g, " ");
      const handled = (args) => ({
        async run() {
          if (norm.includes("DELETE FROM oauth_states WHERE expires_at <= ?")) {
            for (const [k, v] of states) if (v.expires_at <= args[0]) states.delete(k);
            return { success: true };
          }
          if (norm.includes("INSERT INTO oauth_states")) {
            const [state_hash, return_to, created_at, expires_at] = args;
            states.set(state_hash, { state_hash, return_to, created_at, expires_at });
            return { success: true };
          }
          if (norm.includes("DELETE FROM oauth_states WHERE state_hash = ?")) {
            states.delete(args[0]);
            return { success: true };
          }
          if (norm.includes("DELETE FROM github_sessions WHERE expires_at <= ?")) {
            for (const [k, v] of sessions) if (v.expires_at <= args[0]) sessions.delete(k);
            return { success: true };
          }
          if (norm.includes("INSERT INTO github_sessions")) {
            const [token_hash, github_user_id, github_login, starred, starred_verified_at, created_at, expires_at] = args;
            assert.ok(norm.includes("NULL"), "access_token_enc must be NULL (no stored GitHub token)");
            sessions.set(token_hash, { token_hash, github_user_id, github_login, access_token_enc: null, starred, starred_verified_at, created_at, expires_at });
            return { success: true };
          }
          if (norm.includes("DELETE FROM github_sessions WHERE token_hash = ?")) {
            sessions.delete(args[0]);
            return { success: true };
          }
          if (norm.includes("INSERT INTO ip_rate_limits") || norm.includes("INSERT INTO counters")) {
            return basePrepare(sql).bind(...args).run();
          }
          if (norm.includes("INSERT INTO claims")) {
            const withGh = norm.includes("github_user_id");
            const [client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at] = args;
            if (claims.some((c) => c.client_hash === client_hash)) throw new Error("UNIQUE constraint failed: claims.client_hash");
            if (claims.some((c) => c.serial === serial)) throw new Error("UNIQUE constraint failed: claims.serial");
            if (claims.some((c) => c.amount_fen === amount_fen)) throw new Error("UNIQUE constraint failed: claims.amount_fen");
            const github_user_id = withGh ? args[9] : null;
            if (github_user_id && claims.some((c) => c.github_user_id === github_user_id)) {
              throw new Error("UNIQUE constraint failed: claims.github_user_id");
            }
            const seq = claims.length ? Math.max(...claims.map((c) => c.seq)) + 1 : 1;
            claims.push({ seq, client_hash, serial, amount_fen, tier_id, nickname, mode, perk_id, claim_via, created_at, github_user_id, github_login: withGh ? args[10] : null });
            return { success: true };
          }
          throw new Error("Unhandled oauth run SQL: " + sql);
        },
        async first() {
          if (norm.includes("SELECT * FROM oauth_states WHERE state_hash = ?")) return states.get(args[0]) || null;
          if (norm.includes("SELECT * FROM github_sessions WHERE token_hash = ?")) return sessions.get(args[0]) || null;
          if (norm.includes("SELECT * FROM claims WHERE github_user_id = ?")) return claims.find((c) => c.github_user_id === args[0]) || null;
          return basePrepare(sql).bind(...args).first();
        },
        async all() {
          return basePrepare(sql).bind(...args).all();
        }
      });
      return {
        bind(...args) { return handled(args); },
        first() { return basePrepare(sql).first(); },
        all() { return basePrepare(sql).all(); }
      };
    }
  };
}

const OAUTH_ENV = { GITHUB_CLIENT_ID: "test-client-id", GITHUB_CLIENT_SECRET: "test-client-secret" };

function mockGithub({ user = { id: 4242, login: "octo-tester" }, starred = true } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "https://github.com/login/oauth/access_token") {
      const body = JSON.parse(init.body);
      assert.equal(body.client_secret, "test-client-secret");
      return new Response(JSON.stringify({ access_token: "gho_mock_access_token", token_type: "bearer" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url === "https://api.github.com/user") {
      assert.equal(init.headers["User-Agent"], "debt-dividend-stats");
      return new Response(JSON.stringify(user), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url === "https://api.github.com/user/starred/abccd77/debt-dividend") {
      return new Response(null, { status: starred ? 204 : 404 });
    }
    throw new Error("Unexpected fetch " + url);
  };
  return { calls, restore() { globalThis.fetch = original; } };
}

async function loginAndGetSession(env, opts) {
  const start = await worker.fetch(makeReq("/api/auth/github/start?return_to=" + encodeURIComponent("https://abccd77.github.io/debt-dividend/")), env);
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get("Location"));
  assert.equal(loc.origin + loc.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(loc.searchParams.get("scope"), null, "least privilege: no scope requested");
  assert.equal(loc.searchParams.get("client_id"), "test-client-id");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://worker.example/api/auth/github/callback");
  const state = loc.searchParams.get("state");
  assert.ok(state && state.length >= 32);
  const gh = mockGithub(opts);
  let cb;
  try {
    cb = await worker.fetch(makeReq("/api/auth/github/callback?code=mock-code&state=" + encodeURIComponent(state)), env);
  } finally {
    gh.restore();
  }
  assert.equal(cb.status, 302);
  const back = cb.headers.get("Location");
  assert.ok(back.startsWith("https://abccd77.github.io/debt-dividend/#gh_session="), back);
  const session = decodeURIComponent(back.split("#gh_session=")[1]);
  return { session, state };
}

test("OAuth off: stats reports authEnabled false, auth routes answer cleanly, anonymous claim unchanged", async () => {
  const env = makeEnv(createOauthMockD1());
  const stats = await (await worker.fetch(makeReq("/api/stats"), env)).json();
  assert.equal(stats.mode, "live");
  assert.equal(stats.authEnabled, false);
  assert.equal(stats.starCheckRequired, false);

  const pre = await worker.fetch(makeReq("/api/stats", "OPTIONS"), env);
  assert.ok((pre.headers.get("Access-Control-Allow-Headers") || "").includes("Authorization"));

  const start = await worker.fetch(makeReq("/api/auth/github/start"), env);
  assert.equal(start.status, 503);
  assert.equal((await start.json()).error, "auth_not_configured");
  const cb = await worker.fetch(makeReq("/api/auth/github/callback?code=x&state=y"), env);
  assert.equal(cb.status, 503);

  const me = await worker.fetch(makeReq("/api/auth/me"), env);
  assert.equal(me.status, 200);
  assert.equal((await me.json()).authenticated, false);

  const claim = await worker.fetch(makeReq("/api/claim", "POST", { clientToken: "anon-oauth-off-0001", nickname: "匿名照旧" }), env);
  assert.equal(claim.status, 200);
  assert.equal((await claim.json()).alreadyClaimed, false);
});

test("OAuth on: start validates return_to, stores single-use state; bad/replayed state rejected", async () => {
  const db = createOauthMockD1();
  const env = makeEnv(db, OAUTH_ENV);
  const stats = await (await worker.fetch(makeReq("/api/stats"), env)).json();
  assert.equal(stats.authEnabled, true);

  const evil = await worker.fetch(makeReq("/api/auth/github/start?return_to=" + encodeURIComponent("https://evil.example/phish")), env);
  assert.equal(evil.status, 302);
  const stored = Array.from(db._states.values());
  assert.equal(stored.length, 1);
  assert.equal(stored[0].return_to, "https://abccd77.github.io/debt-dividend/");

  const bad = await worker.fetch(makeReq("/api/auth/github/callback?code=abc&state=forged-state-value"), env);
  assert.equal(bad.status, 400);

  const { session, state } = await loginAndGetSession(env);
  assert.ok(session.length >= 32);
  for (const k of db._sessions.keys()) assert.notEqual(k, session, "only the session hash is stored");
  const replay = await worker.fetch(makeReq("/api/auth/github/callback?code=abc&state=" + encodeURIComponent(state)), env);
  assert.equal(replay.status, 400);
});

test("OAuth on: Bearer session, starred account claims once across devices, logout kills session", async () => {
  const db = createOauthMockD1();
  const env = makeEnv(db, OAUTH_ENV);

  const noAuth = await worker.fetch(makeReq("/api/claim", "POST", { clientToken: "anon-should-not-work", nickname: "x" }), env);
  assert.equal(noAuth.status, 401);
  assert.equal((await noAuth.json()).error, "github_login_required");

  const meNo = await worker.fetch(makeReq("/api/auth/me"), env);
  assert.equal(meNo.status, 401);

  const { session } = await loginAndGetSession(env, { starred: true });
  const auth = { Authorization: "Bearer " + session };
  const me = await (await worker.fetch(makeReq("/api/auth/me", "GET", null, auth), env)).json();
  assert.equal(me.authenticated, true);
  assert.equal(me.login, "octo-tester");
  assert.equal(me.starred, true);
  assert.equal(me.alreadyClaimed, false);

  const c1 = await (await worker.fetch(makeReq("/api/claim", "POST", { nickname: "第一台设备" }, auth), env)).json();
  assert.equal(c1.alreadyClaimed, false);
  assert.equal(db._claims.length, 1);
  assert.equal(db._claims[0].github_user_id, "4242");

  // Same GitHub account logs in again from another browser/device -> same claim
  const { session: session2 } = await loginAndGetSession(env, { starred: true });
  assert.notEqual(session2, session);
  const c2res = await worker.fetch(makeReq("/api/claim", "POST", { nickname: "另一台设备", clientToken: "different-device-token" }, { Authorization: "Bearer " + session2 }), env);
  const c2 = await c2res.json();
  assert.equal(c2res.status, 200);
  assert.equal(c2.alreadyClaimed, true);
  assert.equal(c2.claim.serial, c1.claim.serial);
  assert.equal(c2.claim.amountFen, c1.claim.amountFen);
  assert.equal(db._claims.length, 1);

  const meAfter = await (await worker.fetch(makeReq("/api/auth/me", "GET", null, auth), env)).json();
  assert.equal(meAfter.alreadyClaimed, true);
  assert.equal(meAfter.claim.serial, c1.claim.serial);

  const out = await worker.fetch(makeReq("/api/auth/logout", "POST", null, auth), env);
  assert.equal(out.status, 200);
  const meOut = await worker.fetch(makeReq("/api/auth/me", "GET", null, auth), env);
  assert.equal(meOut.status, 401);
});

test("OAuth on: non-starred account gets 403 star_required and no row is written", async () => {
  const db = createOauthMockD1();
  const env = makeEnv(db, OAUTH_ENV);
  const { session } = await loginAndGetSession(env, { user: { id: 777, login: "not-starred" }, starred: false });
  const auth = { Authorization: "Bearer " + session };
  const me = await (await worker.fetch(makeReq("/api/auth/me", "GET", null, auth), env)).json();
  assert.equal(me.starred, false);
  const res = await worker.fetch(makeReq("/api/claim", "POST", { nickname: "没点星" }, auth), env);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "star_required");
  assert.equal(db._claims.length, 0);
});
