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
