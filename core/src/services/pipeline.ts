import type { Db } from '../infrastructure/db.ts';
import type { ResearchPacket } from './packet.ts';
import { newId } from '../infrastructure/log.ts';

export type ContentLevel = 'news_brief' | 'business_explainer' | 'deep_dive' | 'market_pulse' | 'hold';

export function startRun(db: Db, topic: { kind: string; ref: string }) {
  const id = newId('run');
  db.prepare('INSERT INTO pipeline_runs (run_id, topic_kind, topic_ref, status) VALUES (?,?,?,?)').run(id, topic.kind, topic.ref, 'started');
  return id;
}

export function reclaimStaleRuns(db: Db, minutes = 15): number {
  const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
  const r = db.prepare("UPDATE pipeline_runs SET status='abandoned', finished_at=?, reasons_json=? WHERE status='started' AND created_at < ?")
    .run(new Date().toISOString(), JSON.stringify(['pipeline heartbeat expired']), cutoff);
  return Number(r.changes ?? 0);
}

export function finishRun(db: Db, runId: string, level: ContentLevel, reasons: string[], status = 'finished') {
  db.prepare('UPDATE pipeline_runs SET status=?, level=?, reasons_json=?, finished_at=? WHERE run_id=?')
    .run(status, level, JSON.stringify(reasons), new Date().toISOString(), runId);
}

/** Research must be complete before a draft is allowed. */
export function researchGate(packet: ResearchPacket): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const sources = new Set(packet.evidence.map((e) => e.source).filter(Boolean));
  const primary = packet.evidence.some((e) => /SEC|Federal Reserve|European Central Bank|EIA|BIS|Bank of England/i.test(e.source)) || packet.facts.some((f) => /SEC XBRL/i.test(f.source));
  const independent = sources.size;
  if (!primary) reasons.push('缺少一手材料（SEC/央行/官方数据）');
  if (independent < 2) reasons.push(`独立来源不足（${independent}）`);
  if (!packet.counter.length) reasons.push('缺少反方或不确定性');
  return { ok: reasons.length === 0, reasons };
}

export function decideLevel(input: {
  topicKind: string;
  targetLevel: 'news_brief' | 'business_explainer' | 'deep_dive';
  packet: ResearchPacket;
  reviewVerdict: string | null;
  proseScore: number;
  readabilityScore: number;
  hasNews: boolean;
  bodyParagraphs: number;
}): { level: ContentLevel; reasons: string[] } {
  const { packet, targetLevel, reviewVerdict, proseScore, readabilityScore, hasNews, bodyParagraphs } = input;
  const gate = researchGate(packet);
  if (!gate.ok) return { level: 'hold', reasons: gate.reasons };
  if (!hasNews) return { level: 'market_pulse', reasons: ['只有行情与数据，没有可核验的新闻事件'] };
  const rank: Record<string, number> = { news_brief: 1, business_explainer: 2, deep_dive: 3 };
  const cap = (level: ContentLevel, reason: string): { level: ContentLevel; reasons: string[] } => (rank[level] > rank[targetLevel] ? { level: targetLevel, reasons: [`受目标形态 ${targetLevel} 限制`, reason] } : { level, reasons: [reason] });
  if (reviewVerdict !== 'PASS') return { level: 'hold', reasons: [`审稿未通过：${reviewVerdict ?? 'unknown'}`] };
  if (proseScore < 80) return { level: 'hold', reasons: [`文风 ${proseScore} < 80`] };
  if (readabilityScore < 80) return { level: 'news_brief', reasons: [`可读性 ${readabilityScore} < 80，降为 News Brief`] };
  const independent = new Set(packet.evidence.map((e) => e.source).filter(Boolean)).size;
  if (bodyParagraphs >= 6 && proseScore >= 88 && readabilityScore >= 85 && independent >= 3) {
    return cap('deep_dive', '一手材料 + ≥3 来源 + 审稿 PASS + 可读性 ≥85');
  }
  if (bodyParagraphs >= 4 && readabilityScore >= 80) {
    return cap('business_explainer', '一手材料 + 审稿 PASS + 可读性 ≥80，解释机制但不足以做 Deep Dive');
  }
  return cap('news_brief', '事实可靠，但篇幅/深度只能作为 News Brief');
}
