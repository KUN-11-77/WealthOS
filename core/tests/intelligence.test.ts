import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';
import {
  PROMPTS,
  compareEvent,
  estimateCost,
  setKeyOverride,
  spendUsd,
  status,
  summarizeArticle,
  validateCitations,
  type GenerateFn,
} from '../src/infrastructure/intelligence.ts';

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-ai-'));
  const db = openDb(join(dir, 'test.sqlite'));
  return { db, dir, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function seedArticle(db: ReturnType<typeof freshDb>['db']) {
  const articleId = 'ar-test';
  db.prepare(
    `INSERT INTO articles (article_id, source_id, url, canonical_url, content_hash, title, summary, published_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(articleId, 's-cnbc', 'https://x.test/a', 'https://x.test/a', 'h1', 'Apple beats earnings estimates', 'Services revenue rose 12%.', new Date().toISOString());
  return articleId;
}

const fake = (payload: unknown): GenerateFn => async () => ({
  raw: typeof payload === 'string' ? payload : JSON.stringify(payload),
  promptTokens: 1000,
  completionTokens: 200,
});

test('citations: only verbatim quotes from the supplied evidence survive', () => {
  const evidence = [
    { sourceId: 'a1', title: 'Apple beats earnings estimates', summary: 'Services revenue rose 12%.', url: 'https://x/1', source: 'CNBC', publishedAt: null },
  ];
  const good = validateCitations([{ sourceId: 'a1', quote: 'Services revenue rose 12%' }], evidence);
  assert.equal(good.valid.length, 1);
  assert.equal(good.dropped, 0);

  const fabricated = validateCitations([{ sourceId: 'a1', quote: 'Tim Cook resigned' }], evidence);
  assert.equal(fabricated.valid.length, 0);
  assert.equal(fabricated.dropped, 1);

  const unknownSource = validateCitations([{ sourceId: 'nope', quote: 'Services revenue' }], evidence);
  assert.equal(unknownSource.valid.length, 0);
});

test('summary: valid model output returns answer with citations and cost is recorded', async () => {
  const { db, cleanup } = freshDb();
  setKeyOverride('test-key');
  try {
    const articleId = seedArticle(db);
    const result = await summarizeArticle(
      db,
      articleId,
      fake({ answer: '服务收入增长 12%。', citations: [{ sourceId: articleId, quote: 'Services revenue rose 12%' }], unknowns: [] }),
    );
    assert.equal(result?.status, 'ok');
    assert.equal(result?.citations.length, 1);
    assert.ok((result?.usage?.costUsd ?? 0) > 0);
    assert.ok(spendUsd(db) > 0, 'spend is persisted locally');
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('summary: fabricated citation degrades to refusal instead of a confident answer', async () => {
  const { db, cleanup } = freshDb();
  setKeyOverride('test-key');
  try {
    const articleId = seedArticle(db);
    const result = await summarizeArticle(
      db,
      articleId,
      fake({ answer: 'CEO 已辞职。', citations: [{ sourceId: articleId, quote: 'Tim Cook resigned' }], unknowns: [] }),
    );
    assert.equal(result?.status, 'insufficient');
    assert.equal(result?.answer, null);
    assert.match(result?.warnings.join(' ') ?? '', /无法核验/);
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('summary: malformed model output is rejected, not partially trusted', async () => {
  const { db, cleanup } = freshDb();
  setKeyOverride('test-key');
  try {
    const articleId = seedArticle(db);
    const result = await summarizeArticle(db, articleId, fake('not json at all'));
    assert.equal(result?.status, 'invalid');
    assert.equal(result?.answer, null);
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('compare: fewer than two reports is refused without calling the model', async () => {
  const { db, cleanup } = freshDb();
  setKeyOverride('test-key');
  try {
    const articleId = seedArticle(db);
    db.prepare("INSERT INTO events (event_id, type, title, occurred_at) VALUES ('ev-1','earnings','Apple beats','2026-12-04T00:00:00Z')").run();
    db.prepare('INSERT INTO event_articles (event_id, article_id) VALUES (?,?)').run('ev-1', articleId);
    let called = false;
    const spy: GenerateFn = async () => {
      called = true;
      return { raw: '{}', promptTokens: 0, completionTokens: 0 };
    };
    const result = await compareEvent(db, 'ev-1', spy);
    assert.equal(result?.status, 'insufficient');
    assert.equal(called, false, 'must refuse before spending tokens');
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('status: exposes prompt versions, policy and whether a key is present', () => {
  const { db, cleanup } = freshDb();
  try {
    setKeyOverride(null);
    const off = status(db);
    assert.equal(off.configured, false);
    assert.equal(off.prompts.length, PROMPTS.length);
    assert.ok(off.prompts.every((p) => p.version >= 1));
    setKeyOverride('k');
    assert.equal(status(db).configured, true);
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('cost: deterministic per-million pricing', () => {
  assert.equal(estimateCost(1_000_000, 0), 0.27);
  assert.equal(estimateCost(0, 1_000_000), 1.1);
  assert.equal(estimateCost(0, 0), 0);
});

test('briefing: valid teaching JSON is stored with verified citations; fabricated quotes are refused', async () => {
  const { db, cleanup } = freshDb();
  setKeyOverride('test-key');
  try {
    const articleId = seedArticle(db);
    const second = db.prepare(
      `INSERT INTO articles (article_id, source_id, url, canonical_url, content_hash, title, summary, published_at)
       VALUES ('ar-second','s-cnbc','https://x.test/b','https://x.test/b','h2','Apple beats again','Analysts raised targets.',?)`,
    ).run(new Date().toISOString());
    db.prepare("INSERT INTO events (event_id, type, title, occurred_at) VALUES ('ev-b','earnings','Apple beats','2026-12-04T00:00:00Z')").run();
    db.prepare('INSERT INTO event_articles (event_id, article_id) VALUES (?,?)').run('ev-b', articleId);
    db.prepare('INSERT INTO event_articles (event_id, article_id) VALUES (?,?)').run('ev-b', 'ar-second');
    assert.ok(second);

    const { generateBriefing } = await import('../src/services/briefing.ts');
    const topic = { kind: 'event' as const, ref: 'ev-b', title: 'Apple beats' };
    const good = await generateBriefing(db, topic, async () => ({
      raw: JSON.stringify({
        title: '苹果财报超预期：新手解读',
        whatHappened: '苹果财报超预期。',
        whyItMatters: '说明服务收入仍有韧性。',
        mechanism: ['财报 → 预期变化 → 股价'],
        terms: [{ term: 'EPS', plain: '每股收益' }],
        watch: ['下季度指引'],
        uncertainties: ['单一来源'],
        citations: [{ sourceId: articleId, quote: 'Services revenue rose 12%' }],
      }),
      promptTokens: 100,
      completionTokens: 50,
    }));
    assert.equal(good.status, 'ok');
    assert.ok(good.briefingId);
    const rows = db.prepare('SELECT COUNT(*) AS n FROM briefings').get() as { n: number };
    assert.equal(rows.n, 1);

    const bad = await generateBriefing(db, topic, async () => ({
      raw: JSON.stringify({ title: 't', whatHappened: 'x', whyItMatters: 'y', mechanism: [], terms: [], watch: [], uncertainties: [], citations: [{ sourceId: articleId, quote: 'fabricated quote' }] }),
      promptTokens: 10,
      completionTokens: 5,
    }));
    assert.equal(bad.status, 'insufficient');
  } finally {
    setKeyOverride(undefined);
    cleanup();
  }
});

test('lesson: style lint rejects AI tells and thin structure', async () => {
  const { lintLesson } = await import('../src/services/lesson.ts');
  const good = {
    title: 't', hook: '2011 年 9 月，Netflix 用户打开邮箱，看到一封涨价和拆分的通知。', conceptPlain: 'c', caseNarrative: 'n',
    mechanism: ['a', 'b', 'c'], textbookSays: 'x', counterpoint: '反方观点：这个解释可能只是事后叙事，真正的原因也许不同。',
    takeaway: 'y', questions: ['q1', 'q2'],
  };
  assert.deepEqual(lintLesson(good), []);
  assert.ok(lintLesson({ ...good, hook: '在当今快速变化的市场中，我们...' }).some((p) => p.includes('banned')));
  assert.ok(lintLesson({ ...good, mechanism: ['a'] }).some((p) => p.includes('mechanism')));
});

test('quality: numbers absent from evidence are flagged, years are not', async () => {
  const { unsupportedNumbers } = await import('../src/services/quality.ts');
  const evidence = [{ sourceId: 'a', title: 'AMD falls 8.12% to 450.63', summary: '60-day return -12.59%', url: '', source: 'x', publishedAt: null }];
  assert.deepEqual(unsupportedNumbers('AMD 下跌 8.12% 至 450.63 美元，60 日 -12.59%。', evidence), []);
  const bad = unsupportedNumbers('AMD 下跌 9.99%，市值 123 亿美元。', evidence);
  assert.ok(bad.some((n) => n.includes('9.99')));
});
