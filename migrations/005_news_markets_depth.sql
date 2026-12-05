-- News depth: source tiers, reading state, highlights; Markets depth: alert rules,
-- watch reasons, broader macro coverage.

ALTER TABLE sources ADD COLUMN tier INTEGER NOT NULL DEFAULT 3;
ALTER TABLE sources ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE sources ADD COLUMN topics TEXT NOT NULL DEFAULT '';

UPDATE sources SET tier = 1 WHERE source_id IN ('s-fed', 's-sec', 's-fred');
UPDATE sources SET tier = 3 WHERE source_id IN ('s-cnbc', 's-nasdaq');
UPDATE sources SET topics = 'macro,policy' WHERE source_id IN ('s-fed', 's-ecb', 's-bis');
UPDATE sources SET topics = 'markets' WHERE source_id IN ('s-cnbc', 's-mw');
UPDATE sources SET topics = 'filings,companies' WHERE source_id = 's-sec';
UPDATE sources SET topics = 'filings,policy' WHERE source_id = 's-sec-press';

INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note, tier, topics) VALUES
  ('s-sec-press', 'p-rss', 'SEC Press Releases', 'https://www.sec.gov/news/pressreleases.rss', 'rss', 1800, 'Public domain; link + summary only', 1, 'filings,policy'),
  ('s-mw', 'p-rss', 'MarketWatch Top Stories', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 'rss', 900, 'Headline + summary + link only', 3, 'markets'),
  ('s-ecb', 'p-rss', 'European Central Bank', 'https://www.ecb.europa.eu/rss/press.html', 'rss', 1800, 'Public press releases; link only', 1, 'macro,policy'),
  ('s-bis', 'p-rss', 'Bank for International Settlements', 'https://www.bis.org/doclist/all_pressrels.rss', 'rss', 3600, 'Public press releases; link only', 1, 'macro,regulation');

ALTER TABLE articles ADD COLUMN saved_at TEXT;
ALTER TABLE articles ADD COLUMN read_at TEXT;
ALTER TABLE articles ADD COLUMN reading_minutes INTEGER;
ALTER TABLE articles ADD COLUMN topic TEXT;

CREATE TABLE IF NOT EXISTS highlights (
  highlight_id TEXT PRIMARY KEY,
  article_id   TEXT REFERENCES articles(article_id) ON DELETE CASCADE,
  note_id      TEXT REFERENCES notes(note_id) ON DELETE CASCADE,
  quote        TEXT NOT NULL,
  comment      TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (article_id IS NOT NULL OR note_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_highlights_article ON highlights(article_id);

ALTER TABLE watchlist_items ADD COLUMN reason TEXT;

CREATE TABLE IF NOT EXISTS alerts (
  alert_id          TEXT PRIMARY KEY,
  instrument_id     TEXT NOT NULL REFERENCES instruments(instrument_id),
  direction         TEXT NOT NULL,            -- above | below
  threshold         REAL NOT NULL,
  note              TEXT,
  enabled           INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_checked_at   TEXT,
  last_triggered_at TEXT,
  last_state        TEXT                      -- armed | triggered | unknown
);
CREATE INDEX IF NOT EXISTS idx_alerts_instrument ON alerts(instrument_id);

INSERT OR IGNORE INTO macro_series (series_id, title, unit, frequency, source_id) VALUES
  ('VIXCLS', 'CBOE Volatility Index', 'index', 'daily', 's-fred'),
  ('DCOILWTICO', 'Crude Oil, WTI', 'USD/barrel', 'daily', 's-fred'),
  ('DTWEXBGS', 'Trade Weighted Dollar Index', 'index', 'daily', 's-fred'),
  ('DGS30', '30-Year Treasury Yield', 'percent', 'daily', 's-fred');
