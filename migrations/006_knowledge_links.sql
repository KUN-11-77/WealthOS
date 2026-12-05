-- Knowledge depth: tags and wiki-link backlinks between notes.
CREATE TABLE IF NOT EXISTS note_tags (
  note_id TEXT NOT NULL REFERENCES notes(note_id) ON DELETE CASCADE,
  tag     TEXT NOT NULL,
  PRIMARY KEY(note_id, tag)
);

CREATE TABLE IF NOT EXISTS note_links (
  from_note TEXT NOT NULL REFERENCES notes(note_id) ON DELETE CASCADE,
  to_note   TEXT NOT NULL REFERENCES notes(note_id) ON DELETE CASCADE,
  PRIMARY KEY(from_note, to_note)
);

CREATE INDEX IF NOT EXISTS idx_note_links_to ON note_links(to_note);
