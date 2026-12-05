-- FRED retired series id CPI (404); the SA headline CPI series is CPIAUCSL.
UPDATE macro_series SET series_id = 'CPIAUCSL', title = 'Consumer Price Index (SA)' WHERE series_id = 'CPI';
DELETE FROM macro_observations WHERE series_id = 'CPI';
