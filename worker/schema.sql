-- Cloudflare D1 schema for debt-dividend v8 (full parity with server/app.py).
-- Zero PII stored: only SHA-256 client_hash, daily salted ip_hash, and 1-12 char fun nickname.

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
  claim_via TEXT NOT NULL DEFAULT 'star',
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

-- Optional GitHub OAuth migration (non-destructive). Apply each statement once;
-- "duplicate column name" on the ALTERs simply means it was already applied.
-- No raw GitHub access tokens are stored: access_token_enc stays NULL (Star is checked in the callback).
ALTER TABLE claims ADD COLUMN github_user_id TEXT;
ALTER TABLE claims ADD COLUMN github_login TEXT;
ALTER TABLE claims ADD COLUMN starred_verified_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_github_user ON claims(github_user_id) WHERE github_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS github_sessions (
  token_hash TEXT PRIMARY KEY,
  github_user_id TEXT NOT NULL,
  github_login TEXT NOT NULL,
  access_token_enc TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  starred_verified_at INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_github_sessions_expires ON github_sessions (expires_at);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  return_to TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states (expires_at);
