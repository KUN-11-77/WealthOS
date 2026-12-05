-- Full-text search for notes and a durable audit trail for user-visible mutations.
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
  title, body_md, content='notes', content_rowid='rowid', tokenize='unicode61'
);

INSERT INTO notes_fts (notes_fts) VALUES ('rebuild');

CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts (rowid, title, body_md) VALUES (new.rowid, new.title, new.body_md);
END;

CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, body_md) VALUES ('delete', old.rowid, old.title, old.body_md);
END;

CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, body_md) VALUES ('delete', old.rowid, old.title, old.body_md);
  INSERT INTO notes_fts (rowid, title, body_md) VALUES (new.rowid, new.title, new.body_md);
END;

CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_events(ts DESC);
