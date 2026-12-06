import type { Db } from '../infrastructure/db.ts';
import type { ResearchPacket } from './packet.ts';
import { newId } from '../infrastructure/log.ts';

export type ContentLevel = 'feature' | 'brief' | 'market_pulse' | 'hold';

export function startRun(db: Db, topic: { kind: string; ref: string }) {
  const id = newId('run');
  db.prepare('INSERT INTO pipeline_runs (run_id, topic_kind, topic_ref, status) VALUES (?,?,?,?)').run(id, topic.kind, topic.ref, 'started');
  return id;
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
  packet: ResearchPacket;
  reviewVerdict: string | null;
  proseScore: number;
  readabilityScore: number;
  hasNews: boolean;
  bodyParagraphs: number;
}): { level: ContentLevel; reasons: string[] } {
  const { packet, reviewVerdict, proseScore, readabilityScore, hasNews, bodyParagraphs } = input;
  const gate = researchGate(packet);
  if (!gate.ok) return { level: 'hold', reasons: gate.reasons };
  if (!hasNews) return { level: 'market_pulse', reasons: ['只有行情与数据，没有可核验的新闻事件'] };
  if (reviewVerdict !== 'PASS') return { level: 'hold', reasons: [`审稿未通过：${reviewVerdict ?? 'unknown'}`] };
  if (proseScore < 80) return { level: 'hold', reasons: [`文风 ${proseScore} < 80`] };
  if (readabilityScore < 80) return { level: 'brief', reasons: [`可读性 ${readabilityScore} < 80，不得作为 Feature`] };
  if (bodyParagraphs >= 4 && proseScore >= 85) return { level: 'feature', reasons: ['一手材料 + 独立来源 + 审稿 PASS + 段落充足'] };
  return { level: 'brief', reasons: ['事实可靠，但分析深度或篇幅不足以成为 Feature'] };
}
