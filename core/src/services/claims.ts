import type { Db } from '../infrastructure/db.ts';
import { newId } from '../infrastructure/log.ts';

type ClaimType = 'verified_fact' | 'company_statement' | 'third_party' | 'analyst_opinion' | 'editorial_inference' | 'forecast' | 'hypothesis';

/** Build a claim ledger for a briefing from its citations and prose. Internal only. */
export function buildClaimLedger(db: Db, briefingId: string) {
  const row = db.prepare('SELECT title, payload_json, citations_json, packet_id FROM briefings WHERE briefing_id=?').get(briefingId) as { title: string; payload_json: string; citations_json: string; packet_id: string | null } | undefined;
  if (!row) return { briefingId, claims: 0 };
  const payload = JSON.parse(row.payload_json) as { title?: string; body?: unknown };
  const citations = JSON.parse(row.citations_json || '[]') as Array<{ quote?: string; url?: string; source?: string }>;
  const body = Array.isArray(payload.body) ? payload.body.map(String) : [];
  let packetText = '';
  if (row.packet_id) {
    const p = db.prepare('SELECT market_json, calculations_json, facts_json FROM research_packets WHERE packet_id=?').get(row.packet_id) as { market_json: string; calculations_json: string; facts_json: string } | undefined;
    packetText = p ? `${p.market_json} ${p.calculations_json} ${p.facts_json}` : '';
  }
  const packetNumbers = new Set([...packetText.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]));
  db.prepare('DELETE FROM claims WHERE briefing_id=?').run(briefingId);
  const insert = db.prepare('INSERT INTO claims (claim_id,briefing_id,text,claim_type,source_label,source_url,location,status) VALUES (?,?,?,?,?,?,?,?)');
  let n = 0;
  for (const [pi, para] of body.entries()) {
    for (const [si, raw] of para.split(/(?<=[。！？])/).map((s) => s.trim()).filter(Boolean).entries()) {
      if (raw.length < 12) continue;
      const tokens = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
      const st = tokens(raw);
      let cit: { quote?: string; url?: string; source?: string } | undefined;
      let best = 0;
      for (const c of citations) {
        const ct = tokens(c.quote ?? '');
        if (!ct.size) continue;
        let inter = 0;
        for (const t of st) if (ct.has(t)) inter += 1;
        const score = inter / Math.max(1, Math.min(st.size, ct.size));
        if (score > best) { best = score; cit = c; }
      }
      if (best < 0.35) cit = undefined;
      const sourceMatch = citations.find((c) => c.source && raw.includes(c.source));
      if (!cit && sourceMatch && /据|报道|披露|公告/.test(raw)) cit = sourceMatch;
      let type: ClaimType = 'editorial_inference';
      if (cit) type = 'third_party';
      else if (/据.{2,12}(报道|披露|公告|显示)/.test(raw)) type = 'third_party';
      else if (/预计|有望|将会|可能/.test(raw)) type = 'forecast';
      else if (/认为|判断|说明|意味着/.test(raw)) type = 'editorial_inference';
      const nums = [...raw.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
      const packetVerified = nums.length > 0 && nums.every((n) => packetNumbers.has(n));
      if (packetVerified && !cit) { type = 'verified_fact'; }
      const status = cit || packetVerified ? 'verified' : 'unverified';
      insert.run(newId('clm'), briefingId, raw, type, cit?.source ?? (packetVerified ? 'WealthOS packet' : null), cit?.url ?? null, `body.${pi + 1}.${si + 1}`, status);
      n += 1;
    }
  }
  return { briefingId, claims: n, verified: (db.prepare("SELECT COUNT(*) n FROM claims WHERE briefing_id=? AND status='verified'").get(briefingId) as { n: number }).n, unverified: (db.prepare("SELECT COUNT(*) n FROM claims WHERE briefing_id=? AND status='unverified'").get(briefingId) as { n: number }).n };
}

export function listClaims(db: Db, briefingId: string, limit = 50) {
  return db.prepare('SELECT * FROM claims WHERE briefing_id=? ORDER BY location LIMIT ?').all(briefingId, limit);
}

export function claimCoverage(db: Db, briefingId: string) {
  const row = db.prepare("SELECT COUNT(*) n, SUM(status='verified') v FROM claims WHERE briefing_id=?").get(briefingId) as { n: number; v: number | null };
  return { briefingId, claims: row.n, verified: row.v ?? 0, ratio: row.n ? Math.round(((row.v ?? 0) / row.n) * 100) / 100 : 0 };
}
