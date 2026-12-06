UPDATE jobs SET outcome = CASE
  WHEN status = 'ok' THEN 'published'
  WHEN result_json LIKE '%"status":"held"%' THEN 'held'
  WHEN result_json LIKE '%"status":"insufficient"%' THEN 'held'
  ELSE 'failed'
END
WHERE outcome IS NULL AND status IN ('ok','error','dead');
