CREATE TABLE IF NOT EXISTS case_theory (
  case_id TEXT NOT NULL,
  concept_id TEXT NOT NULL,
  question TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (case_id, concept_id)
);
