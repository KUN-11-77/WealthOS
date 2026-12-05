import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';
import { addCaseEvidence, addHypothesis, concludeCase, createCase, getCase, listCases, reviewCase } from '../src/services/cases.ts';

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-case-'));
  const db = openDb(join(dir, 'test.sqlite'));
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('case: question -> hypothesis -> evidence -> conclusion -> review', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: 'AI capex 是否改变半导体盈利预期？', symbol: 'NVDA', scope: 'theme' });
    assert.ok(caseId);
    assert.equal(listCases(db).length, 1);

    const h = addHypothesis(db, caseId, {
      statement: 'Hyperscaler CapEx 上行会带动 GPU/HBM 需求',
      mechanism: 'CapEx → GPU 订单 → 收入',
      invalidation: '若 CapEx 增速转负，假设失效',
      confidence: 4,
    });
    assert.ok(h);

    addCaseEvidence(db, caseId, { kind: 'article', label: 'CapEx 新闻', stance: 'support', url: 'https://x.test/a' });
    addCaseEvidence(db, caseId, { kind: 'fact', label: '收入同比增长 65%', stance: 'support' });
    addCaseEvidence(db, caseId, { kind: 'peer', label: '同业下跌', stance: 'counter' });

    const before = getCase(db, caseId)!;
    assert.equal(before.evidenceCounts.support, 2);
    assert.equal(before.evidenceCounts.counter, 1);
    assert.ok(before.checks.find((c) => c.key === 'invalidation')?.passed);
    assert.equal(before.checks.find((c) => c.key === 'conclusion')?.passed, false);

    const conclusion = concludeCase(db, caseId, { statement: '证据支持但需跟踪 CapEx 指引', confidence: 3, nextChecks: '下季度 CapEx' });
    assert.ok(conclusion);

    const after = getCase(db, caseId)!;
    assert.equal(after.status, 'concluded');
    assert.equal(after.conclusions[0].version, 1);
    assert.ok(after.score >= 80);

    const review = reviewCase(db, caseId, { trigger: 'earnings', conclusion: 'revise', notes: 'CapEx 指引下修' });
    assert.ok(review);
    assert.equal(getCase(db, caseId)!.status, 'testing');
    assert.equal(getCase(db, caseId)!.reviews.length, 1);
  } finally {
    cleanup();
  }
});

test('case: missing case returns null and empty lists are safe', () => {
  const { db, cleanup } = freshDb();
  try {
    assert.equal(getCase(db, 'nope'), null);
    assert.equal(addHypothesis(db, 'nope', { statement: 'x' }), null);
    assert.equal(concludeCase(db, 'nope', { statement: 'x', confidence: 3 }), null);
    assert.deepEqual(listCases(db), []);
  } finally {
    cleanup();
  }
});
