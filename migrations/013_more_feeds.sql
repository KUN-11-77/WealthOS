-- Additional independent outlets (verified reachable): business/tech coverage.
INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note, tier, topics, preview_fetch, language) VALUES
  ('s-fortune', 'p-rss', 'Fortune', 'https://fortune.com/feed/', 'rss', 1800, 'Headline + summary + link only', 3, 'business', 1, 'en'),
  ('s-techcrunch', 'p-rss', 'TechCrunch', 'https://techcrunch.com/feed/', 'rss', 1200, 'Headline + summary + link only', 3, 'tech', 1, 'en'),
  ('s-ars', 'p-rss', 'Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index', 'rss', 1800, 'Headline + summary + link only', 3, 'tech', 1, 'en');
