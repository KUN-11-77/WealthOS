-- Research cases: question -> hypothesis -> evidence -> conclusion -> review.
CREATE TABLE IF NOT EXISTS research_cases (
  case_id    TEXT PRIMARY KEY,
  symbol     TEXT,
  scope      TEXT NOT NULL DEFAULT 'company',   -- company | industry | theme
  question   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open',      -- open | testing | concluded | archived
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS case_hypotheses (
  hypothesis_id TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES research_cases(case_id) ON DELETE CASCADE,
  statement     TEXT NOT NULL,
  mechanism     TEXT,
  invalidation  TEXT,
  confidence    INTEGER NOT NULL DEFAULT 3,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS case_evidence (
  evidence_id   TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES research_cases(case_id) ON DELETE CASCADE,
  hypothesis_id TEXT REFERENCES case_hypotheses(hypothesis_id) ON DELETE SET NULL,
  kind          TEXT NOT NULL,                  -- article | fact | quote | peer | filing | note
  ref_id        TEXT,
  label         TEXT NOT NULL,
  url           TEXT,
  stance        TEXT NOT NULL DEFAULT 'context',-- support | counter | context
  excerpt       TEXT,
  added_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS case_conclusions (
  conclusion_id TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES research_cases(case_id) ON DELETE CASCADE,
  version       INTEGER NOT NULL,
  statement     TEXT NOT NULL,
  confidence    INTEGER NOT NULL DEFAULT 3,
  next_checks   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS case_reviews (
  review_id  TEXT PRIMARY KEY,
  case_id    TEXT NOT NULL REFERENCES research_cases(case_id) ON DELETE CASCADE,
  trigger    TEXT NOT NULL,                     -- earnings | news | price | manual
  conclusion TEXT NOT NULL,                     -- hold | revise | invalidate
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
