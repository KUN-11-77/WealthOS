CREATE TABLE IF NOT EXISTS learning_progress (
  concept_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'studied',   -- studied | mastered
  last_studied TEXT NOT NULL,
  review_stage INTEGER NOT NULL DEFAULT 0,  -- 0 new, 1 after 3d, 2 after 7d, 3 after 30d
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
