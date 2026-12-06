INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, region, enabled, license_note, refresh_secs, tier, language, topics, preview_fetch) VALUES
  ('s-nvidia-ir', 'p-rss', 'NVIDIA Newsroom', 'https://nvidianews.nvidia.com/releases.xml', 'rss', 'US', 1, 'Official company releases', 900, 1, 'en', 'company,technology', 1),
  ('s-apple-ir', 'p-rss', 'Apple Newsroom', 'https://www.apple.com/newsroom/rss-feed.rss', 'rss', 'US', 1, 'Official company releases', 900, 1, 'en', 'company,technology', 1);
