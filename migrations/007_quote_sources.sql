-- Market fallbacks must be recorded honestly: a Yahoo/Stooq bar is not a Nasdaq quote.
INSERT OR IGNORE INTO providers (provider_id, name, kind, license, base_url) VALUES
  ('p-yahoo', 'Yahoo Finance', 'market', 'public', 'https://finance.yahoo.com'),
  ('p-stooq', 'Stooq', 'market', 'public', 'https://stooq.com');

INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note, tier, topics) VALUES
  ('s-yahoo', 'p-yahoo', 'Yahoo Finance (EOD)', 'https://query1.finance.yahoo.com', 'quote', 3600, 'EOD fallback; not real-time', 3, 'markets'),
  ('s-stooq', 'p-stooq', 'Stooq daily history', 'https://stooq.com', 'quote', 3600, 'EOD fallback; not real-time', 3, 'markets');
