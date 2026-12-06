import type { Db } from '../infrastructure/db.ts';

/** Fetch and store the text of the latest SEC filings that don't have it yet. */
export async function ensureFilingTexts(db: Db, companyId: string, limit = 3): Promise<number> {
  const rows = db.prepare(
    `SELECT f.filing_id, f.url FROM filings f LEFT JOIN filing_texts t ON t.filing_id = f.filing_id
     WHERE f.company_id = ? AND t.filing_id IS NULL AND f.form_type IN ('10-Q','10-K','8-K','NT 10-Q')
     ORDER BY f.filed_at DESC LIMIT ?`,
  ).all(companyId, limit) as Array<{ filing_id: string; url: string }>;
  let stored = 0;
  for (const f of rows) {
    try {
      const res = await fetch(f.url, { headers: { 'user-agent': 'WealthOS research contact@example.com' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const html = await res.text();
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#\d+;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text.length < 200) continue;
      db.prepare('INSERT OR REPLACE INTO filing_texts (filing_id, text) VALUES (?,?)').run(f.filing_id, text.slice(0, 12000));
      stored += 1;
    } catch { /* best effort */ }
  }
  return stored;
}
