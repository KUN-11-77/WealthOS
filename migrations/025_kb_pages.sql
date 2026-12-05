CREATE TABLE IF NOT EXISTS kb_pages (
  book_id TEXT NOT NULL,
  page_no INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (book_id, page_no)
);
CREATE VIRTUAL TABLE IF NOT EXISTS kb_pages_fts USING fts5(book_id UNINDEXED, page_no UNINDEXED, text);
