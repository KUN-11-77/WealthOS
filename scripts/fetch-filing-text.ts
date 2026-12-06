import { openDb } from '../core/src/infrastructure/db.ts';

const db = openDb();
const rows = db.prepare("SELECT filing_id, form_type, url FROM filings WHERE company_id='co-nvda' AND form_type IN ('NT 10-Q','10-Q','8-K') ORDER BY filed_at DESC LIMIT 4").all() as Array<{ filing_id: string; form_type: string; url: string }>;
for (const f of rows) {
  try {
    const res = await fetch(f.url, { headers: { 'user-agent': 'WealthOS research contact@example.com' } });
    if (!res.ok) { console.log(f.form_type, res.status); continue; }
    const html = await res.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();
    db.prepare('INSERT OR REPLACE INTO filing_texts (filing_id, text) VALUES (?,?)').run(f.filing_id, text.slice(0, 12000));
    console.log(f.form_type, f.url, text.length);
  } catch (e) { console.log(f.form_type, 'error', (e as Error).message); }
}
