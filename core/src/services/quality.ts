import type { EvidenceItem } from '../infrastructure/intelligence.ts';

export type QualityCheck = { key: string; label: string; passed: boolean; detail?: string };

/** Numbers in the draft that do not appear anywhere in the frozen evidence pack. */
export function unsupportedNumbers(text: string, evidence: EvidenceItem[]): string[] {
  const haystack = evidence.map((e) => `${e.title} ${e.summary ?? ''}`).join(' ');
  const normalized = haystack.replace(/[,，\s]/g, '');
  const found = new Set<string>();
  const re = /(\d+(?:\.\d+)?)\s*(%|美元|亿|万亿|倍|bp|个基点)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[1];
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (n >= 1900 && n <= 2100 && !m[2]) continue; // years
    if (normalized.includes(raw.replace(/\.0+$/, ''))) continue;
    if (normalized.includes(raw)) continue;
    found.add(`${raw}${m[2] ?? ''}`);
  }
  return [...found].slice(0, 12);
}

export function evaluateAnalysis(input: {
  body: string[];
  counterpoint: string;
  watch: string[];
  citations: Array<{ sourceId: string; quote: string }>;
  evidence: EvidenceItem[];
}): { score: number; checks: QualityCheck[]; warnings: string[] } {
  const text = [...input.body, input.counterpoint].join('\n');
  const nums = unsupportedNumbers(text, input.evidence);
  const checks: QualityCheck[] = [
    { key: 'citations', label: '引用可核验', passed: input.citations.length >= 1, detail: `${input.citations.length} 条` },
    { key: 'body', label: '正文至少 3 段', passed: input.body.length >= 3, detail: `${input.body.length} 段` },
    { key: 'counter', label: '包含反方', passed: input.counterpoint.trim().length >= 20 },
    { key: 'watch', label: '包含观察指标', passed: input.watch.length >= 1, detail: `${input.watch.length} 条` },
    { key: 'numbers', label: '数字复核提示', passed: true, detail: nums.length ? `需人工复核：${nums.join('、')}` : '全部命中证据' },
  ];
  const score = Math.round((checks.filter((c) => c.passed).length / checks.length) * 100);
  return { score, checks, warnings: nums };
}

export type AiReview = {
  verdict: 'PASS' | 'REVISE' | 'REJECT';
  issues: Array<{ location: string; type: string; severity: string; suggestion: string }>;
  summary: string;
};

/** Parse the red-team model output; tolerant of code fences. */
export function parseAiReview(raw: string): AiReview | null {
  const t = raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  let obj: unknown;
  try { obj = JSON.parse(t); } catch {
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { obj = JSON.parse(t.slice(a, b + 1)); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const verdict = String(o.verdict ?? '').toUpperCase();
  if (!['PASS', 'REVISE', 'REJECT'].includes(verdict)) return null;
  const issues = Array.isArray(o.issues)
    ? o.issues.map((x) => {
        const r = (x ?? {}) as Record<string, unknown>;
        return { location: String(r.location ?? ''), type: String(r.type ?? ''), severity: String(r.severity ?? ''), suggestion: String(r.suggestion ?? '') };
      }).slice(0, 12)
    : [];
  return { verdict: verdict as AiReview['verdict'], issues, summary: String(o.summary ?? '') };
}
