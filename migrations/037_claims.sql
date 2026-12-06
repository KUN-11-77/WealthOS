CREATE TABLE IF NOT EXISTS claims (
  claim_id TEXT PRIMARY KEY,
  briefing_id TEXT NOT NULL,
  text TEXT NOT NULL,
  claim_type TEXT NOT NULL,
  source_label TEXT,
  source_url TEXT,
  location TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_claims_briefing ON claims(briefing_id);
