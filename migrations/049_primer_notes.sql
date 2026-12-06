CREATE TABLE IF NOT EXISTS primer_notes (
  lesson_id TEXT PRIMARY KEY,
  understand TEXT NOT NULL DEFAULT '',
  unclear TEXT NOT NULL DEFAULT '',
  examples TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
