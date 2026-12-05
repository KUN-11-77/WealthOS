import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';
import { addCaseEvidence, addHypothesis, concludeCase, createCase, exportCaseMarkdown, getCase, listCases, listViewpoints, reviewCase, suggestEvidence, triageCases } from '../src/services/cases.ts';
import { insertArticle } from '../src/infrastructure/sync.ts';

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

test('case: evidence suggestions are deterministic, deduped and never auto-attached', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: '这条新闻对该公司的意义是什么？', symbol: 'AAPL' });
    insertArticle(db, {
      sourceId: 's-cnbc', title: 'Apple beats earnings estimates as services grow',
      url: 'https://x.test/apple-case', summary: 'Services revenue rose.',
      publishedAt: new Date().toISOString(),
    });
    const first = suggestEvidence(db, caseId)!;
    assert.ok(first.items.length > 0);
    const article = first.items.find((i) => i.kind === 'article');
    assert.ok(article, 'related articles are suggested');

    addCaseEvidence(db, caseId, { kind: article!.kind, label: article!.label, url: article!.url ?? undefined, refId: article!.refId ?? undefined, stance: 'context' });
    const second = suggestEvidence(db, caseId)!;
    assert.ok(!second.items.some((i) => i.label === article!.label && i.kind === 'article'), 'attached evidence is not suggested again');

    assert.equal(suggestEvidence(db, 'nope'), null);
    assert.equal(getCase(db, caseId)!.evidence.length, 1, 'suggestions do not attach automatically');
  } finally {
    cleanup();
  }
});

test('triage: concluded cases surface new filings/articles/earnings after last touch', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: '这条新闻对 AAPL 的意义是什么？', symbol: 'AAPL' });
    addCaseEvidence(db, caseId, { kind: 'fact', label: '收入增长', stance: 'support' });
    concludeCase(db, caseId, { statement: '维持判断', confidence: 3 });

    assert.equal(triageCases(db).items.length, 0, 'freshly concluded case is not due');

    // A new article mentioning Apple appears after the case was touched.
    insertArticle(db, {
      sourceId: 's-cnbc', title: 'Apple faces new antitrust probe in Europe',
      url: 'https://x.test/apple-antitrust', summary: 'Regulators opened a probe.', publishedAt: new Date().toISOString(),
    });
    db.prepare('UPDATE research_cases SET updated_at = ? WHERE case_id = ?').run(new Date(Date.now() - 60_000).toISOString(), caseId);

    const due = triageCases(db).items;
    assert.equal(due.length, 1);
    assert.ok(due[0].reasons.some((r) => r.includes('新报道')), due[0].reasons.join(','));

    reviewCase(db, caseId, { trigger: 'news', conclusion: 'hold', notes: '已复核' });
    assert.equal(triageCases(db).items.length, 0, 'reviewing clears the reminder');
  } finally {
    cleanup();
  }
});

test('case: markdown export keeps evidence, conclusions, reviews and caveats', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: '导出测试：这条新闻意味着什么？', symbol: 'AAPL' });
    addHypothesis(db, caseId, { statement: 'H', invalidation: 'I' });
    addCaseEvidence(db, caseId, { kind: 'article', label: 'A', stance: 'counter', url: 'https://x.test/a' });
    concludeCase(db, caseId, { statement: '结论', confidence: 4 });
    reviewCase(db, caseId, { trigger: 'news', conclusion: 'hold' });
    const md = exportCaseMarkdown(db, caseId)!;
    assert.match(md, /## 证据矩阵/);
    assert.match(md, /## 结论版本/);
    assert.match(md, /v1/);
    assert.match(md, /## 复核记录/);
    assert.match(md, /不构成投资建议/);
    assert.ok(exportCaseMarkdown(db, 'nope') === null);

    const views = listViewpoints(db).items;
    assert.equal(views.length, 1);
    assert.equal(views[0].version, 1);
    assert.equal(views[0].lastReview?.conclusion, 'hold');
  } finally {
    cleanup();
  }
});

test('triage: a filing filed on the same calendar day still triggers review', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: '同日报税申报是否改变判断？', symbol: 'AAPL' });
    concludeCase(db, caseId, { statement: '维持', confidence: 3 });
    db.prepare('UPDATE research_cases SET updated_at = ? WHERE case_id = ?').run('2026-12-05T10:00:00.000Z', caseId);
    db.prepare(
      `INSERT INTO filings (filing_id, company_id, form_type, accession, filed_at, period, url)
       VALUES ('fl-1','co-aapl','8-K','0000-26-1','2026-12-05',NULL,'https://sec.gov/x')`,
    ).run();
    const due = triageCases(db).items;
    assert.equal(due.length, 1);
    assert.ok(due[0].reasons.some((r) => r.includes('新申报')), due[0].reasons.join(','));
  } finally {
    cleanup();
  }
});

test('evidence: placeholder example.com URLs are rejected', () => {
  const { db, cleanup } = freshDb();
  try {
    const { caseId } = createCase(db, { question: '占位链接测试是否被拒？', symbol: 'AAPL' });
    assert.throws(() => addCaseEvidence(db, caseId, { kind: 'article', label: 'x', stance: 'support', url: 'https://example.com/a' }), /placeholder/);
    assert.throws(() => addCaseEvidence(db, caseId, { kind: 'article', label: 'x', stance: 'support', url: 'not a url' }), /invalid/);
  } finally {
    cleanup();
  }
});
