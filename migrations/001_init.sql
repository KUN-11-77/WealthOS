-- WealthOS schema v1 — derived from blueprint §15.2 数据库分层与表设计
-- Layers: Reference / Content / Market / Research / Operations
PRAGMA foreign_keys = ON;

-- ---------- Operation metadata ----------
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------- Reference: identity & source index ----------
CREATE TABLE IF NOT EXISTS providers (
  provider_id   TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL,             -- news | disclosure | market | macro | ai
  license       TEXT NOT NULL DEFAULT 'unknown',  -- public | licensed | byo-key | unknown
  status        TEXT NOT NULL DEFAULT 'active',   -- active | paused | error
  base_url      TEXT,
  config_json   TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sources (
  source_id     TEXT PRIMARY KEY,
  provider_id   TEXT NOT NULL REFERENCES providers(provider_id),
  name          TEXT NOT NULL,
  url           TEXT NOT NULL,
  kind          TEXT NOT NULL,             -- rss | sec-edgar | quote | macro
  region        TEXT NOT NULL DEFAULT 'US',
  enabled       INTEGER NOT NULL DEFAULT 1,
  license_note  TEXT,
  refresh_secs  INTEGER NOT NULL DEFAULT 600,
  last_fetch_at TEXT,
  last_status   TEXT,                      -- ok | error | never
  last_error    TEXT
);

CREATE TABLE IF NOT EXISTS companies (
  company_id      TEXT PRIMARY KEY,        -- internal stable id
  cik             TEXT UNIQUE,
  lei             TEXT,
  name            TEXT NOT NULL,
  ticker          TEXT,
  exchange        TEXT,
  sic             TEXT,
  industry        TEXT,
  aliases_json    TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS instruments (
  instrument_id TEXT PRIMARY KEY,
  company_id    TEXT REFERENCES companies(company_id),
  symbol        TEXT NOT NULL,
  figi          TEXT,
  mic           TEXT NOT NULL DEFAULT 'XNAS',
  type          TEXT NOT NULL DEFAULT 'equity',  -- equity | etf | index
  currency      TEXT NOT NULL DEFAULT 'USD',
  active        INTEGER NOT NULL DEFAULT 1,
  UNIQUE(symbol, mic)
);

-- ---------- Content: news, events, filings ----------
CREATE TABLE IF NOT EXISTS articles (
  article_id     TEXT PRIMARY KEY,
  source_id      TEXT NOT NULL REFERENCES sources(source_id),
  url            TEXT NOT NULL,
  canonical_url  TEXT NOT NULL,
  content_hash   TEXT NOT NULL,
  title          TEXT NOT NULL,
  summary        TEXT,
  author         TEXT,
  published_at   TEXT,
  fetched_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  license_status TEXT NOT NULL DEFAULT 'link-only',  -- link-only | excerpt | full-licensed
  body_status    TEXT NOT NULL DEFAULT 'pointer',    -- pointer | excerpt | full
  read_state     INTEGER NOT NULL DEFAULT 0,
  starred        INTEGER NOT NULL DEFAULT 0,
  UNIQUE(canonical_url)
);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC);

CREATE TABLE IF NOT EXISTS events (
  event_id    TEXT PRIMARY KEY,
  type        TEXT NOT NULL,               -- earnings | mna | regulation | product | macro ...
  title       TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  importance  INTEGER NOT NULL DEFAULT 3,  -- 1..5
  summary     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS article_entities (
  article_id  TEXT NOT NULL REFERENCES articles(article_id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,               -- company | instrument | event
  entity_id   TEXT NOT NULL,
  confidence  REAL NOT NULL DEFAULT 0.5,
  PRIMARY KEY(article_id, entity_type, entity_id)
);

CREATE TABLE IF NOT EXISTS event_articles (
  event_id   TEXT NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(article_id) ON DELETE CASCADE,
  relation   TEXT NOT NULL DEFAULT 'report',
  PRIMARY KEY(event_id, article_id)
);

CREATE TABLE IF NOT EXISTS filings (
  filing_id  TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(company_id),
  form_type  TEXT NOT NULL,
  accession  TEXT NOT NULL,
  filed_at   TEXT NOT NULL,
  period     TEXT,
  url        TEXT NOT NULL,
  description TEXT,
  UNIQUE(accession)
);
CREATE INDEX IF NOT EXISTS idx_filings_company ON filings(company_id, filed_at DESC);

CREATE TABLE IF NOT EXISTS financial_facts (
  fact_id    TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(company_id),
  concept    TEXT NOT NULL,                -- us-gaap:Revenue ...
  label      TEXT,
  unit       TEXT NOT NULL DEFAULT 'USD',
  value      REAL NOT NULL,
  period_end TEXT NOT NULL,
  period_type TEXT NOT NULL DEFAULT 'FY',  -- FY | Q
  fy         INTEGER,
  fp         TEXT,
  form       TEXT,
  accession  TEXT,
  filed_at   TEXT,
  source_url TEXT,
  UNIQUE(company_id, concept, period_end, period_type, accession)
);
CREATE INDEX IF NOT EXISTS idx_facts_company ON financial_facts(company_id, concept, period_end DESC);

-- ---------- Market: quotes, bars, macro ----------
CREATE TABLE IF NOT EXISTS quotes (
  quote_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  instrument_id  TEXT NOT NULL REFERENCES instruments(instrument_id),
  ts             TEXT NOT NULL,
  price          REAL NOT NULL,
  change         REAL,
  change_pct     REAL,
  prev_close     REAL,
  volume         REAL,
  market_status  TEXT NOT NULL DEFAULT 'unknown', -- pre | open | post | closed | unknown
  delay_minutes  INTEGER NOT NULL DEFAULT 0,
  freshness      TEXT NOT NULL DEFAULT 'delayed', -- realtime | delayed | eod | stale
  source_id      TEXT REFERENCES sources(source_id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_quotes_instrument ON quotes(instrument_id, ts DESC);

CREATE TABLE IF NOT EXISTS bars (
  instrument_id TEXT NOT NULL REFERENCES instruments(instrument_id),
  interval      TEXT NOT NULL DEFAULT '1d',
  ts            TEXT NOT NULL,
  open REAL, high REAL, low REAL, close REAL NOT NULL, volume REAL,
  source_id     TEXT REFERENCES sources(source_id),
  PRIMARY KEY(instrument_id, interval, ts)
);

CREATE TABLE IF NOT EXISTS macro_series (
  series_id TEXT PRIMARY KEY,
  title     TEXT NOT NULL,
  unit      TEXT,
  frequency TEXT,
  source_id TEXT REFERENCES sources(source_id)
);

CREATE TABLE IF NOT EXISTS macro_observations (
  series_id TEXT NOT NULL REFERENCES macro_series(series_id) ON DELETE CASCADE,
  date      TEXT NOT NULL,
  value     REAL,
  PRIMARY KEY(series_id, date)
);

CREATE TABLE IF NOT EXISTS watchlists (
  watchlist_id TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS watchlist_items (
  watchlist_id  TEXT NOT NULL REFERENCES watchlists(watchlist_id) ON DELETE CASCADE,
  instrument_id TEXT NOT NULL REFERENCES instruments(instrument_id),
  position      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(watchlist_id, instrument_id)
);

-- ---------- Research: projects, theses, evidence, notes ----------
CREATE TABLE IF NOT EXISTS projects (
  project_id  TEXT PRIMARY KEY,
  company_id  TEXT REFERENCES companies(company_id),
  title       TEXT NOT NULL,
  question    TEXT,
  status      TEXT NOT NULL DEFAULT 'active', -- active | paused | closed
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS theses (
  thesis_id  TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  version    INTEGER NOT NULL DEFAULT 1,
  statement  TEXT NOT NULL,
  stance     TEXT NOT NULL DEFAULT 'neutral',  -- long | short | neutral
  confidence INTEGER NOT NULL DEFAULT 3,       -- 1..5
  invalidation TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS evidence (
  evidence_id TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  thesis_id   TEXT REFERENCES theses(thesis_id) ON DELETE SET NULL,
  kind        TEXT NOT NULL,               -- article | filing | fact | note | url | quote
  ref_id      TEXT,
  url         TEXT,
  snippet     TEXT,
  stance      TEXT NOT NULL DEFAULT 'support', -- support | counter | context
  added_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS notes (
  note_id    TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(project_id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  body_md    TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------- Operations: sync & audit ----------
CREATE TABLE IF NOT EXISTS sync_jobs (
  job_id      TEXT PRIMARY KEY,
  provider_id TEXT REFERENCES providers(provider_id),
  kind        TEXT NOT NULL,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL DEFAULT 'running', -- running | ok | error
  items       INTEGER NOT NULL DEFAULT 0,
  error_code  TEXT,
  error_msg   TEXT
);

CREATE TABLE IF NOT EXISTS audit_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor       TEXT NOT NULL DEFAULT 'system',
  action      TEXT NOT NULL,
  object_type TEXT,
  object_id   TEXT,
  detail_json TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ---------- Full-text search ----------
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  title, summary, content='articles', content_rowid='rowid', tokenize='unicode61'
);
