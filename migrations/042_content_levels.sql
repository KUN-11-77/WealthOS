ALTER TABLE briefings ADD COLUMN content_level TEXT;
ALTER TABLE briefings ADD COLUMN level_reason TEXT;
ALTER TABLE briefings ADD COLUMN gate_results TEXT;
ALTER TABLE briefings ADD COLUMN downgrade_from TEXT;
CREATE TABLE IF NOT EXISTS pipeline_runs (
  run_id TEXT PRIMARY KEY,
  topic_kind TEXT NOT NULL,
  topic_ref TEXT,
  status TEXT NOT NULL,
  level TEXT,
  reasons_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);
