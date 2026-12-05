CREATE TABLE IF NOT EXISTS kb_books (
  book_id TEXT PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL,
  license TEXT NOT NULL, source_url TEXT NOT NULL, fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kb_sections (
  section_id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES kb_books(book_id),
  chapter INTEGER, slug TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(section_id UNINDEXED, title, text);
