import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBlocking, lintAnalysis, normalizePercents } from '../src/services/briefing.ts';
import { validateCitations } from '../src/infrastructure/intelligence.ts';

test('near-miss percentage is corrected to the packet value', () => {
  const r = normalizePercents('5 日累计上涨 3.79%，20 日上涨 1%。', [3.76, 0.96]);
  assert.equal(r.bad.length, 0);
  assert.match(r.text, /3\.76%/);
  assert.match(r.text, /0\.96%/);
});

test('gross mismatch is reported, not silently changed', () => {
  const r = normalizePercents('60 日累计下跌 15.69%。', [14.22, 3.76]);
  assert.deepEqual(r.bad, ['15.69%']);
  assert.match(r.text, /15\.69%/);
});

test('high severity blocks regardless of other issues', () => {
  assert.equal(isBlocking({ verdict: 'REVISE', issues: [{ location: '', type: 'x', severity: 'high', suggestion: 'n' }], summary: '' }), true);
  assert.equal(isBlocking({ verdict: 'REVISE', issues: [{ location: '', type: 'x', severity: 'medium', suggestion: 'n' }], summary: '' }), false);
});

test('tutorial-style headline is rejected', () => {
  assert.ok(lintAnalysis('AMD 单日下跌 8.12%：新手如何理解这次波动').some((p) => p.includes('clickbait')));
});

test('fabricated citation is rejected', () => {
  const evidence = [{ sourceId: 's1', title: 't', summary: 'the company said revenue rose 3%', url: 'https://example.com', source: 'Example', publishedAt: null }];
  const { valid } = validateCitations([{ sourceId: 's1', quote: 'revenue doubled in one day', url: 'https://example.com', source: 'Example' }], evidence);
  assert.equal(valid.length, 0);
});
