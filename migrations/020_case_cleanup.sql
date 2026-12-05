-- Notes must not keep a dangling case reference when a case disappears.
UPDATE notes SET case_id = NULL WHERE case_id IS NOT NULL AND case_id NOT IN (SELECT case_id FROM research_cases);

CREATE TRIGGER IF NOT EXISTS notes_case_cleanup AFTER DELETE ON research_cases BEGIN
  UPDATE notes SET case_id = NULL WHERE case_id = old.case_id;
END;
