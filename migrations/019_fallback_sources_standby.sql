-- Fallback market providers are registered for attribution but are not scheduled;
-- keeping them enabled made the pipeline look permanently overdue.
UPDATE sources SET enabled = 0 WHERE source_id IN ('s-yahoo', 's-stooq');
