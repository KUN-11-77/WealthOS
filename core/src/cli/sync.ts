import { openDb } from '../infrastructure/db.ts';
import { runSync, type SyncKind } from '../infrastructure/sync.ts';

const ALL: SyncKind[] = ['news', 'quotes', 'macro', 'filings', 'facts'];
const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const kinds = (requested.length ? requested : ALL).filter((k): k is SyncKind => (ALL as string[]).includes(k));

if (!kinds.length) {
  console.error(`Usage: node core/src/cli/sync.ts [${ALL.join('|')}]`);
  process.exit(1);
}

const db = openDb();
const results = await runSync(db, kinds);
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.kind.padEnd(8)} items=${r.items}${r.error ? ` error=${r.error}` : ''}`);
db.close();
process.exit(results.every((r) => r.ok) ? 0 : 2);
