CREATE TABLE IF NOT EXISTS research_packets (
  packet_id TEXT PRIMARY KEY,
  topic_kind TEXT NOT NULL,
  topic_ref TEXT,
  title TEXT NOT NULL,
  facts_json TEXT NOT NULL DEFAULT '[]',
  market_json TEXT NOT NULL DEFAULT '[]',
  calculations_json TEXT NOT NULL DEFAULT '[]',
  concepts_json TEXT NOT NULL DEFAULT '[]',
  evidence_json TEXT NOT NULL DEFAULT '[]',
  counter_json TEXT NOT NULL DEFAULT '[]',
  unknowns_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  verdict TEXT,
  review_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
ALTER TABLE briefings ADD COLUMN packet_id TEXT;
