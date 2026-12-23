-- Cloudflare D1 schema for debt-dividend (full parity with server/app.py).
-- Zero raw IPs stored: only SHA-256 client_hash, stable salted ip_hash, and a required display name.
-- All statements are idempotent / backward-compatible with existing production `debt-dividend-db`.

CREATE TABLE IF NOT EXISTS counters (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS claims (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  client_hash TEXT NOT NULL UNIQUE,
  serial TEXT NOT NULL UNIQUE,
  amount_fen INTEGER NOT NULL UNIQUE,
  tier_id TEXT NOT NULL,
  nickname TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT '0-14',
  perk_id TEXT NOT NULL DEFAULT 'skyline-view',
  claim_via TEXT NOT NULL DEFAULT 'direct',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ip_rate_limits (
  ip_hash TEXT NOT NULL,
  utc_day TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, utc_day)
);

CREATE INDEX IF NOT EXISTS idx_claims_rank ON claims (amount_fen DESC, seq ASC);
CREATE INDEX IF NOT EXISTS idx_claims_created_at ON claims (created_at);
CREATE INDEX IF NOT EXISTS idx_rate_limits_day ON ip_rate_limits (utc_day);

-- One-claim-per-person: durable salted IP hash on each claim.
-- SQLite/D1 has no "ADD COLUMN IF NOT EXISTS"; re-running this ALTER on a DB that
-- already has the column fails with "duplicate column name" and can be ignored.
-- The Worker also applies the same ALTER at runtime so a deploy stays compatible
-- even if this file is not executed first.
ALTER TABLE claims ADD COLUMN ip_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_claims_ip_hash ON claims(ip_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_ip_hash_unique ON claims(ip_hash) WHERE ip_hash IS NOT NULL;

-- Legacy optional GitHub OAuth tables/columns from the previous release.
-- Kept so existing production D1 stays readable; claiming no longer uses them.
-- ALTER TABLE claims ADD COLUMN github_user_id TEXT;
-- ALTER TABLE claims ADD COLUMN github_login TEXT;
-- ALTER TABLE claims ADD COLUMN starred_verified_at INTEGER;
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_github_user ON claims(github_user_id) WHERE github_user_id IS NOT NULL;
-- CREATE TABLE IF NOT EXISTS github_sessions (...);
-- CREATE TABLE IF NOT EXISTS oauth_states (...);
