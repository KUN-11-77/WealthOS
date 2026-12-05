-- Publisher preview images may be read from the article page (og:image) only for sources
-- that explicitly opt in; official documents stay link-only.
ALTER TABLE sources ADD COLUMN preview_fetch INTEGER NOT NULL DEFAULT 0;
UPDATE sources SET preview_fetch = 1 WHERE source_id IN ('s-cnbc', 's-mw');
