-- MBA-style curriculum spine, historical case library, and generated lessons.
CREATE TABLE IF NOT EXISTS curriculum_modules (
  module_id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS curriculum_concepts (
  concept_id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES curriculum_modules(module_id),
  title TEXT NOT NULL, plain TEXT NOT NULL, textbook TEXT NOT NULL,
  textbook_url TEXT, source_note TEXT
);
CREATE TABLE IF NOT EXISTS case_studies (
  case_id TEXT PRIMARY KEY, title TEXT NOT NULL, year INTEGER, era TEXT NOT NULL,
  summary TEXT NOT NULL, facts_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]', concept_ids_json TEXT NOT NULL DEFAULT '[]',
  image_url TEXT
);
CREATE TABLE IF NOT EXISTS lessons (
  lesson_id TEXT PRIMARY KEY,
  concept_id TEXT REFERENCES curriculum_concepts(concept_id),
  case_id TEXT REFERENCES case_studies(case_id),
  title TEXT NOT NULL, payload_json TEXT NOT NULL,
  sources_json TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL, cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  status TEXT NOT NULL DEFAULT 'ok'
);
CREATE INDEX IF NOT EXISTS idx_lessons_created ON lessons(created_at DESC);
