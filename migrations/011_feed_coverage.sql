-- Reach the Phase 2 breadth target (20 news feeds). Several are topic feeds from the same
-- publishers; duplicate stories collapse in the dedupe pipeline, so this is coverage of
-- topics rather than 20 independent newsrooms (documented in ACCEPTANCE).
INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note, tier, topics, preview_fetch) VALUES
  ('s-cnbc-economy', 'p-rss', 'CNBC Economy', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'rss', 900, 'Headline + summary + link only', 3, 'macro,policy', 1),
  ('s-cnbc-world', 'p-rss', 'CNBC World Markets', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664', 'rss', 900, 'Headline + summary + link only', 3, 'markets,fx', 1),
  ('s-cnbc-politics', 'p-rss', 'CNBC Politics', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000113', 'rss', 1800, 'Headline + summary + link only', 3, 'policy', 1),
  ('s-mw-pulse', 'p-rss', 'MarketWatch Market Pulse', 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse', 'rss', 900, 'Headline + summary + link only', 3, 'markets', 1),
  ('s-mw-rt', 'p-rss', 'MarketWatch Real-time Headlines', 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines', 'rss', 600, 'Headline + summary + link only', 3, 'markets', 1),
  ('s-wsj-world', 'p-rss', 'WSJ World News', 'https://feeds.a.dj.com/rss/RSSWorldNews.xml', 'rss', 900, 'Headline + summary + link only', 3, 'world,policy', 1),
  ('s-wsj-business', 'p-rss', 'WSJ US Business', 'https://feeds.a.dj.com/rss/WSJcomUSBusiness.xml', 'rss', 900, 'Headline + summary + link only', 3, 'business', 1);
