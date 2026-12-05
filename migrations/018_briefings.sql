-- Auto-generated teaching briefs: market + news -> explained mechanism, glossary, evidence.
CREATE TABLE IF NOT EXISTS briefings (
  briefing_id   TEXT PRIMARY KEY,
  topic_kind    TEXT NOT NULL,            -- event | mover | sector | macro
  topic_ref     TEXT,
  title         TEXT NOT NULL,
  payload_json  TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]',
  prompt_id     TEXT NOT NULL,
  prompt_version INTEGER NOT NULL,
  model         TEXT NOT NULL,
  cost_usd      REAL NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'ok', -- ok | insufficient | error
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_briefings_created ON briefings(created_at DESC);
