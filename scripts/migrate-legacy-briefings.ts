import { openDb } from '../core/src/infrastructure/db.ts';

const db = openDb();
const rows = db.prepare("SELECT briefing_id, payload_json FROM briefings WHERE payload_json LIKE '%whatHappened%'").all() as Array<{ briefing_id: string; payload_json: string }>;
let n = 0;
for (const r of rows) {
  const p = JSON.parse(r.payload_json) as Record<string, unknown>;
  const body = [p.whatHappened, p.whyItMatters, p.mechanism].filter(Boolean).map(String);
  if (!body.length) continue;
  const np = {
    title: String(p.title ?? ''),
    dek: p.whyItMatters ? String(p.whyItMatters).slice(0, 90) : '',
    body,
    counterpoint: Array.isArray(p.uncertainties) ? p.uncertainties.join('；') : String(p.uncertainties ?? ''),
    watch: Array.isArray(p.watch) ? p.watch.slice(0, 4) : [],
  };
  db.prepare('UPDATE briefings SET payload_json=? WHERE briefing_id=?').run(JSON.stringify(np), r.briefing_id);
  n += 1;
}
console.log(`converted ${n}`);
