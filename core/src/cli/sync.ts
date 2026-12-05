import { openDb } from '../infrastructure/db.ts';
import { runSync, backfillPreviews, type SyncKind } from '../infrastructure/sync.ts';

const ALL: SyncKind[] = ['news', 'quotes', 'macro', 'filings', 'facts'];
const isPreviews = process.argv.includes('previews');
const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const kinds = (requested.length ? requested : ALL).filter((k): k is SyncKind => (ALL as string[]).includes(k));


const db = openDb();
if (isPreviews) {
  const filled = await backfillPreviews(db, undefined, 60);
  console.log(`previews filled=${filled}`);
  db.close();
  process.exit(0);
}

if (!kinds.length) {
  console.error(`Usage: node core/src/cli/sync.ts [${ALL.join('|')}|previews]`);
  db.close();
  process.exit(1);
}
const results = await runSync(db, kinds);
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.kind.padEnd(8)} items=${r.items}${r.error ? ` error=${r.error}` : ''}`);
db.close();
process.exit(results.every((r) => r.ok) ? 0 : 2);
