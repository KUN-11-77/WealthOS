-- Notes may reference a research case; conclusions become trackable viewpoints.
ALTER TABLE notes ADD COLUMN case_id TEXT;
CREATE INDEX IF NOT EXISTS idx_notes_case ON notes(case_id);
