import test from 'node:test';
import assert from 'node:assert/strict';
import { decideLevel, researchGate } from '../src/services/pipeline.ts';
import { scoreReadability } from '../src/services/readability.ts';

const packet = {
  evidence: [
    { sourceId: 'sec:1', source: 'SEC EDGAR', title: '10-Q', summary: 'filing', url: 'https://sec.gov/x' },
    { sourceId: 'a1', source: 'CNBC', title: 'report', summary: 'report', url: 'https://cnbc.com/a' },
    { sourceId: 'a2', source: 'Fortune', title: 'report', summary: 'report', url: 'https://fortune.com/a' },
  ],
  facts: [{ source: 'SEC XBRL', label: 'Revenue', value: 1, unit: 'USD' }],
  counter: ['demand may be unaffected'],
} as never;

test('research gate: primary + independent sources + counter passes', () => {
  assert.equal(researchGate(packet).ok, true);
});

test('research gate: price-only evidence fails', () => {
  const p = { evidence: [{ sourceId: 'market:AMD', source: 'Nasdaq', title: 'quote', summary: '', url: '' }], facts: [], counter: [] } as never;
  assert.equal(researchGate(p).ok, false);
});

test('level: feature requires pass, prose and readability', () => {
  const base = { topicKind: 'event', targetLevel: 'deep_dive' as const, packet, reviewVerdict: 'PASS', proseScore: 90, readabilityScore: 88, hasNews: true, bodyParagraphs: 6 };
  assert.equal(decideLevel(base).level, 'deep_dive');
  assert.equal(decideLevel({ ...base, readabilityScore: 70 }).level, 'news_brief');
  assert.equal(decideLevel({ ...base, reviewVerdict: 'REVISE' }).level, 'hold');
  assert.equal(decideLevel({ ...base, hasNews: false }).level, 'market_pulse');
  assert.equal(decideLevel({ ...base, bodyParagraphs: 4 }).level, 'business_explainer');
  assert.equal(decideLevel({ ...base, targetLevel: 'news_brief' as const }).level, 'news_brief');
});

test('readability: boilerplate and long sentences score below clean prose', () => {
  const clean = scoreReadability({ title: '英伟达披露内控缺陷', dek: '一份监管文件说明了什么', body: ['公司披露了内控缺陷。投资者需要重新评估信息质量。', '这不是财务造假。控制缺陷描述的是流程。', '接下来要看十季报是否按时提交。'], counterpoint: '需求未必受影响。' });
  const boiler = scoreReadability({ title: '一家公司股价下跌', dek: '', body: ['现有证据无法判断原因。价格变化不构成因果。这意味着这可能不是唯一解释。'.repeat(3)], counterpoint: '' });
  assert.ok(clean.score > boiler.score);
  assert.ok(clean.score >= 70);
});
