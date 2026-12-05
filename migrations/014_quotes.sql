-- Daily reading: attributed quotes (bilingual), seeded from seeds/quotes.json on first boot.
CREATE TABLE IF NOT EXISTS quotes_library (
  quote_id   TEXT PRIMARY KEY,
  text_zh    TEXT NOT NULL,
  text_en    TEXT,
  author     TEXT NOT NULL,
  source     TEXT,
  year       INTEGER,
  tags_json  TEXT NOT NULL DEFAULT '[]',
  note       TEXT,
  verified   INTEGER NOT NULL DEFAULT 0,
  provenance TEXT
);
CREATE INDEX IF NOT EXISTS idx_quotes_author ON quotes_library(author);
