import { openDb } from '../core/src/infrastructure/db.ts';
import { copyedit } from '../core/src/services/copyedit.ts';

const db = openDb();
const rows = db.prepare("SELECT briefing_id, packet_id, review_state FROM briefings WHERE status='ok' AND packet_id IS NOT NULL").all() as Array<{ briefing_id: string; packet_id: string; review_state: string | null }>;
let n = 0;
for (const r of rows) {
  if (r.review_state !== 'pass') continue;
  if (copyedit(db, r.briefing_id).score < 90) continue;
  db.prepare("UPDATE research_packets SET editorial_decision='golden_candidate', decided_at=? WHERE packet_id=?").run(new Date().toISOString(), r.packet_id);
  n += 1;
}
const total = (db.prepare("SELECT COUNT(*) n FROM research_packets WHERE editorial_decision='golden_candidate'").get() as { n: number }).n;
console.log({ marked: n, candidates: total });
