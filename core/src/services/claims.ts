import type { Db } from '../infrastructure/db.ts';
import { newId } from '../infrastructure/log.ts';

type ClaimType = 'verified_fact' | 'company_statement' | 'third_party' | 'analyst_opinion' | 'editorial_inference' | 'forecast' | 'hypothesis';

/** Build a claim ledger for a briefing from its citations and prose. Internal only. */
export function buildClaimLedger(db: Db, briefingId: string) {
  const row = db.prepare('SELECT title, payload_json, citations_json FROM briefings WHERE briefing_id=?').get(briefingId) as { title: string; payload_json: string; citations_json: string } | undefined;
  if (!row) return { briefingId, claims: 0 };
  const payload = JSON.parse(row.payload_json) as { title?: string; body?: unknown };
  const citations = JSON.parse(row.citations_json || '[]') as Array<{ quote?: string; url?: string; source?: string }>;
  const body = Array.isArray(payload.body) ? payload.body.map(String) : [];
  db.prepare('DELETE FROM claims WHERE briefing_id=?').run(briefingId);
  const insert = db.prepare('INSERT INTO claims (claim_id,briefing_id,text,claim_type,source_label,source_url,location,status) VALUES (?,?,?,?,?,?,?,?)');
  let n = 0;
  for (const [pi, para] of body.entries()) {
    for (const [si, raw] of para.split(/(?<=[。！？])/).map((s) => s.trim()).filter(Boolean).entries()) {
      if (raw.length < 12) continue;
      const cit = citations.find((c) => c.quote && (raw.includes(c.quote.slice(0, 18)) || c.quote.includes(raw.slice(0, 18))));
      let type: ClaimType = 'editorial_inference';
      if (cit) type = 'third_party';
      else if (/据.{2,12}(报道|披露|公告|显示)/.test(raw)) type = 'third_party';
      else if (/预计|有望|将会|可能/.test(raw)) type = 'forecast';
      else if (/认为|判断|说明|意味着/.test(raw)) type = 'editorial_inference';
      const status = cit ? 'verified' : 'unverified';
      insert.run(newId('clm'), briefingId, raw, type, cit?.source ?? null, cit?.url ?? null, `body.${pi + 1}.${si + 1}`, status);
      n += 1;
    }
  }
  return { briefingId, claims: n, verified: (db.prepare("SELECT COUNT(*) n FROM claims WHERE briefing_id=? AND status='verified'").get(briefingId) as { n: number }).n, unverified: (db.prepare("SELECT COUNT(*) n FROM claims WHERE briefing_id=? AND status='unverified'").get(briefingId) as { n: number }).n };
}

export function listClaims(db: Db, briefingId: string, limit = 50) {
  return db.prepare('SELECT * FROM claims WHERE briefing_id=? ORDER BY location LIMIT ?').all(briefingId, limit);
}
