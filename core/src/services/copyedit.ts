import type { Db } from '../infrastructure/db.ts';

export type CopyeditReport = {
  score: number;
  metrics: {
    sentences: number;
    avgSentence: number;
    longSentenceRatio: number;
    paragraphs: number;
    avgParagraph: number;
    attributions: number;
    numbers: number;
    hedges: number;
    adverbs: number;
    cliches: string[];
  };
  issues: string[];
};

const CLICHES = ['值得注意的是', '不难看出', '众所周知', '综上所述', '换句话说', '在一定程度上', '起到了重要作用', '具有重要意义', '引发广泛关注'];
const HEDGES = ['可能', '或许', '似乎', '大概率', '有望', '预计'];
const ADVERBS = ['非常', '显著', '大幅', '极大', '极为', '十分', '尤其', '明显'];
const ATTRIB = ['表示', '称', '据', '报道', '公告', '披露', '数据显示', 'according to', 'said'];

export function scoreProse(title: string, dek: string, bodyIn: unknown, counterIn: unknown): CopyeditReport {
  const body = Array.isArray(bodyIn) ? bodyIn.map(String).filter(Boolean) : [];
  const counterpoint = typeof counterIn === 'string' ? counterIn : '';
  const text = [title, dek, ...body, counterpoint].join('\n');
  const sentences = text.split(/[。！？!?]/).map((s) => s.trim()).filter(Boolean);
  const lens = sentences.map((s) => s.length);
  const avgSentence = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const longSentenceRatio = lens.length ? lens.filter((n) => n > 45).length / lens.length : 0;
  const paragraphs = body.length;
  const avgParagraph = paragraphs ? body.reduce((a, b) => a + b.length, 0) / paragraphs : 0;
  const count = (words: string[]) => words.reduce((n, w) => n + (text.split(w).length - 1), 0);
  const cliches = CLICHES.filter((w) => text.includes(w));
  const metrics = {
    sentences: sentences.length, avgSentence: Math.round(avgSentence), longSentenceRatio: Math.round(longSentenceRatio * 100) / 100,
    paragraphs, avgParagraph: Math.round(avgParagraph),
    attributions: count(ATTRIB), numbers: (text.match(/\d+(?:\.\d+)?/g) ?? []).length,
    hedges: count(HEDGES), adverbs: count(ADVERBS), cliches,
  };
  const issues: string[] = [];
  if (metrics.longSentenceRatio > 0.35) issues.push('长句比例过高（>35%），影响节奏');
  if (metrics.avgSentence > 38) issues.push('平均句长偏长，建议拆句');
  if (metrics.attributions < 2) issues.push('消息来源/归属过少，判断缺少出处');
  if (metrics.adverbs > 4) issues.push('程度副词过多，削弱准确性');
  if (cliches.length) issues.push(`套话：${cliches.join('、')}`);
  if (metrics.hedges > 6) issues.push('模糊限定词过多，观点不够明确');
  let score = 100;
  score -= Math.min(20, Math.round(metrics.longSentenceRatio * 50));
  score -= Math.min(15, Math.max(0, metrics.avgSentence - 32));
  score -= Math.min(15, Math.max(0, 3 - metrics.attributions) * 5);
  score -= cliches.length * 5;
  score -= Math.min(10, Math.max(0, metrics.adverbs - 3) * 2);
  score -= Math.min(10, Math.max(0, metrics.hedges - 4));
  return { score: Math.max(0, score), metrics, issues };
}

export function copyedit(db: Db, briefingId?: string): CopyeditReport & { title: string } {
  const row = (briefingId
    ? db.prepare('SELECT title, payload_json FROM briefings WHERE briefing_id=?').get(briefingId)
    : db.prepare("SELECT title, payload_json FROM briefings WHERE status='ok' ORDER BY created_at DESC LIMIT 1").get()) as { title: string; payload_json: string } | undefined;
  if (!row) return { title: '', score: 0, metrics: { sentences: 0, avgSentence: 0, longSentenceRatio: 0, paragraphs: 0, avgParagraph: 0, attributions: 0, numbers: 0, hedges: 0, adverbs: 0, cliches: [] }, issues: ['no briefing'] };
  const payload = JSON.parse(row.payload_json) as { title?: string; dek?: string; body?: unknown; counterpoint?: string };
  return { title: String(payload.title ?? row.title), ...scoreProse(String(payload.title ?? row.title), String(payload.dek ?? ''), payload.body, payload.counterpoint) };
}
