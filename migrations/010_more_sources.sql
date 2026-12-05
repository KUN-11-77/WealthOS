-- Broaden Phase 2 coverage with official (Tier 1) and markets media (Tier 3) feeds.
INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note, tier, topics, preview_fetch) VALUES
  ('s-wsj', 'p-rss', 'WSJ Markets', 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', 'rss', 900, 'Headline + summary + link only', 3, 'markets', 1),
  ('s-cnbc-tech', 'p-rss', 'CNBC Technology', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910', 'rss', 900, 'Headline + summary + link only', 3, 'tech,ai-chips', 1),
  ('s-eia', 'p-rss', 'EIA Today in Energy', 'https://www.eia.gov/rss/todayinenergy.xml', 'rss', 3600, 'Public domain; link + summary', 1, 'energy', 0),
  ('s-eu', 'p-rss', 'European Commission', 'https://ec.europa.eu/commission/presscorner/api/rss?language=en', 'rss', 1800, 'Public press releases; link only', 1, 'policy,regulation', 0),
  ('s-fed-speeches', 'p-rss', 'Federal Reserve Speeches', 'https://www.federalreserve.gov/feeds/speeches.xml', 'rss', 3600, 'Public domain; link + summary', 1, 'macro,policy', 0),
  ('s-fed-reg', 'p-rss', 'Federal Reserve Banking Regulation', 'https://www.federalreserve.gov/feeds/press_bcreg.xml', 'rss', 3600, 'Public domain; link + summary', 1, 'regulation', 0),
  ('s-ecb-blog', 'p-rss', 'ECB Blog', 'https://www.ecb.europa.eu/rss/blog.html', 'rss', 7200, 'Public; link + summary', 1, 'macro,policy', 0);
