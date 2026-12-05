CREATE TABLE IF NOT EXISTS editions (
  edition_id TEXT PRIMARY KEY,
  edition_date TEXT NOT NULL,
  slot TEXT NOT NULL,
  status TEXT NOT NULL,
  briefing_id TEXT,
  lesson_id TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (edition_date, slot)
);
