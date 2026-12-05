-- Quote timestamps must be ISO (date or datetime). Provider-raw strings ("Dec 4, 2026")
-- broke ordering and caused misleading clock times; drop them and re-fetch.
DELETE FROM quotes WHERE ts NOT LIKE '____-__-__%';
