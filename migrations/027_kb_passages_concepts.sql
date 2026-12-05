ALTER TABLE kb_books ADD COLUMN module_id TEXT;
ALTER TABLE kb_books ADD COLUMN file_hash TEXT;
ALTER TABLE kb_books ADD COLUMN page_count INTEGER;
ALTER TABLE kb_books ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE kb_books ADD COLUMN language TEXT DEFAULT 'en';

CREATE TABLE IF NOT EXISTS kb_passages (
  passage_id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES kb_books(book_id),
  page_no INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  heading TEXT,
  text TEXT NOT NULL,
  char_len INTEGER NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_passages_book_page ON kb_passages(book_id, page_no);

CREATE TABLE IF NOT EXISTS kb_concept_sources (
  concept_id TEXT NOT NULL,
  passage_id TEXT NOT NULL REFERENCES kb_passages(passage_id),
  book_id TEXT NOT NULL,
  page_no INTEGER NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (concept_id, passage_id)
);

CREATE TABLE IF NOT EXISTS concept_edges (
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'prerequisite',
  PRIMARY KEY (from_id, to_id, kind)
);

CREATE TABLE IF NOT EXISTS kb_ingest_runs (
  run_id TEXT PRIMARY KEY,
  book_id TEXT,
  file_name TEXT,
  file_hash TEXT,
  pages INTEGER NOT NULL DEFAULT 0,
  passages INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
