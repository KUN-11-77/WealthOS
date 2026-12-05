-- Feed-provided preview images (media:content / thumbnail / enclosure) are stored as URLs
-- only; the image itself is never copied into the app database.
ALTER TABLE articles ADD COLUMN image_url TEXT;
