CREATE TABLE IF NOT EXISTS ask_shared_conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  messages_json TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_ask_shared_owner_active
  ON ask_shared_conversations(owner_id, revoked_at, expires_at);

CREATE INDEX IF NOT EXISTS idx_ask_shared_token_active
  ON ask_shared_conversations(token_hash, revoked_at, expires_at);
